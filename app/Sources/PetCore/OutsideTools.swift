import Foundation
import Observation

/// 接外面的工具要用的密钥放在哪；正式用时是系统钥匙串。
public struct ServerVault: Sendable {
    public let read: @Sendable (_ id: String) throws -> [String: String]
    public let save: @Sendable (_ id: String, _ values: [String: String]) throws -> Void
    public let remove: @Sendable (_ id: String) throws -> Void

    public init(read: @escaping @Sendable (String) throws -> [String: String], save: @escaping @Sendable (String, [String: String]) throws -> Void, remove: @escaping @Sendable (String) throws -> Void) {
        (self.read, self.save, self.remove) = (read, save, remove)
    }
}

/// 你接的外面的工具（MCP）：记着有哪些、连接、调用。
@MainActor
@Observable
public final class OutsideTools {
    public typealias Open = @Sendable (LinkOrder) async throws -> any OutsideLink

    /// 开着、关着、连不上、正在连
    public enum State: Equatable, Sendable { case on, off, down(String), opening }

    private struct Entry {
        var token = UUID()
        var link: (any OutsideLink)?
        var opening: Task<any OutsideLink, any Error>?
        var trouble: String?
        var usedAt: Date
    }

    /// 连上了、还没决定接不接的那家
    private struct Trial {
        var token = UUID()
        var link: (any OutsideLink)?
        var values: [String: String] = [:]
        var usedAt: Date
    }

    /// 没连上。原因里可能有它说的话，要当成外面的内容
    private struct NotConnected: LocalizedError {
        let errorDescription: String?
    }

    private static let idle: TimeInterval = 600
    /// 没连上的，过这么久才再试，免得一直重启一个坏了的程序
    private static let retryAfter: TimeInterval = 60
    private static let (maxServers, maxTools, maxName) = (20, 200, 20)

    public private(set) var servers: [OutsideServer] = []
    /// 正在挑工具的那家，挑好了才算接上
    public private(set) var candidate: OutsideServer?
    private var live: [String: Entry] = [:]
    @ObservationIgnored private var trial: Trial?
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let vault: ServerVault
    @ObservationIgnored private let open: Open
    @ObservationIgnored private let running: RunningPrograms
    @ObservationIgnored private let log: (String) -> Void
    /// 她能用的变了
    @ObservationIgnored public var onChange: (() -> Void)?

    public init(paths: PetPaths, vault: ServerVault, open: Open? = nil, log: @escaping (String) -> Void = { _ in }) {
        let setting = ProgramSetting(folder: paths.serverHome)
        (file, self.vault, self.log, running) = (paths.servers, vault, log, setting.running)
        self.open = open ?? { try await MCPLink.open($0, setting: setting) }
        servers = SavedList.read(OutsideServer.self, from: file, where: \.isValid, log: log)
    }

    // MARK: 存

    private func save(_ next: [OutsideServer]) throws {
        try SavedList.write(next, to: file)
        servers = next
    }

    private func find(_ id: String) throws -> OutsideServer {
        guard let server = servers.first(where: { $0.id == id }) else { throw ToolError(L("没有这个工具，可能已经删掉了")) }
        return server
    }

    /// 她能用的真变了才说一声，免得白白重开一段对话
    private func announcing<Result>(_ work: () throws -> Result) rethrows -> Result {
        let before = definitions
        defer { if definitions != before { onChange?() } }
        return try work()
    }

    private func explain(_ error: any Error, _ server: OutsideServer, hasKey: Bool) -> String { (error as? LinkError)?.explained(for: server.how, hasKey: hasKey) ?? error.localizedDescription }

    // MARK: 给她用的

    /// 开着、上次也连得上的
    public var definitions: [ToolDefinition] { servers.filter { $0.isOn && live[$0.id]?.trouble == nil }.flatMap(\.definitions) }

    /// 定时的事里能挑的，一样一行
    var extras: [ScheduleChoice] {
        servers.filter { $0.isOn && live[$0.id]?.trouble == nil }.flatMap { server in
            server.publicTools.map { ScheduleChoice(name: $0.name, label: "\(server.name) · \($0.tool.title)", detail: $0.tool.headline, isAsking: $0.tool.mode != .always, isChange: $0.tool.kind == .change) }
        }
    }

    /// 她要用一个外面的工具：该不该问、卡片写什么、怎么办。不是外面的工具返回 nil。
    public func job(_ name: String, _ arguments: JSONValue, hasOutsideContent: Bool) throws -> AbilityJob? {
        guard let server = servers.first(where: { $0.isOn && name.hasPrefix("\($0.id)__") }), let tool = server.publicTools.first(where: { $0.name == name })?.tool else { return nil }
        let input = try tool.checked(arguments)
        let detail = tool.shown(input)
        // 设过「以后都行」的，看过外面的内容后，会改东西的还是要问
        let isSettled = tool.mode == .always && !(tool.kind == .change && hasOutsideContent)
        let to = switch server.how {
        case let .web(url): L("会发给：{place}", ["place": url.host() ?? ""])
        case let .program(command, _): L("会交给：你电脑上的 {program}", ["program": (command as NSString).lastPathComponent])
        }
        let words = ["server": server.name, "tool": tool.title]
        let question = ToolQuestion(title: L("用「{server}」的「{tool}」", words), detail: detail, to: tool.hasTitle ? "\(to)（\(tool.name)）" : to, canAlways: tool.kind == .look, mark: server.mark(of: tool))
        return AbilityJob(question: isSettled ? nil : question, again: isSettled && tool.kind == .change ? question : nil, activity: L("正在用「{server}」…", words), isOutside: true) { [weak self] in
            // 答应的是卡片上那个；等你点的时候说明变了，就不算
            try self?.editTool(tool.name, in: server.id) { if $0.print == tool.print { $0.mode = .always } }
        } run: { [weak self] in
            guard let self else { throw ToolError("聊天已中断") }
            return try await use(server.id, tool, input)
        } note: { outcome in
            (outcome.isError ? L("用「{server}」的「{tool}」，没成", words) : L("用了「{server}」的「{tool}」", words), .init(sent: OutsideResult.kept(detail), got: OutsideResult.kept(outcome.plain)))
        }
    }

    /// 等你点头、等它连上的这会儿，可能已经在设置里关了，也可能说明变了。
    private func ready(_ id: String, _ tool: OutsideTool) throws -> OutsideServer {
        let server = try find(id)
        guard server.isOn, let now = server.openTools.first(where: { $0.name == tool.name }) else { throw ToolError("对方刚把这个工具关了") }
        guard now.print == tool.print else { throw ToolError("这个工具的说明刚刚变了，重新来一遍，会再问对方") }
        return server
    }

    /// `tool` 是你点头时看到的那个。
    private func use(_ id: String, _ tool: OutsideTool, _ input: JSONValue) async throws -> AbilityJob.Outcome {
        let name = try ready(id, tool).name
        var isAgain = false
        while true {
            let link: any OutsideLink
            do { link = try await connect(id) } catch let error as NotConnected {
                return AbilityJob.Outcome(text: "\(OutsideResult.framed(error.localizedDescription, from: name))\n（没连上，这件事没办）", plain: error.localizedDescription, isError: true)
            }
            let server = try ready(id, tool)
            guard !Task.isCancelled else { throw ToolError("聊天已中断") }
            touch(id)
            defer { touch(id) }
            do {
                let result = try await link.call(tool.name, input)
                let plain = OutsideResult.text(of: result)
                return AbilityJob.Outcome(text: OutsideResult.framed(plain, from: server.name), plain: plain, isError: result["isError"] == .bool(true))
            } catch let error as LinkError where error.trouble == .nothing && !isAgain {
                // 它那边重启过，旧的会话不认了。这次还没办，重新连上再来
                isAgain = true
                hangUp(id)
            } catch {
                if let trouble = (error as? LinkError)?.trouble, ![.refused, .slow, .asksMore].contains(trouble) { hangUp(id) }
                let plain = error is CancellationError ? L("中途断了") : explain(error, server, hasKey: !server.secrets.isEmpty)
                return AbilityJob.Outcome(text: "\(OutsideResult.framed(plain, from: server.name))\n（办没办成不确定，要重试先问过对方）", plain: plain, isError: true)
            }
        }
    }

    // MARK: 连接

    private func touch(_ id: String) { live[id]?.usedAt = Date() }

    /// 已经连着就用现成的；同时来要的合用一次连接。
    private func connect(_ id: String) async throws -> any OutsideLink {
        if let link = live[id]?.link, link.isOpen { return link }
        return try await opening(id).value
    }

    @discardableResult
    private func opening(_ id: String) -> Task<any OutsideLink, any Error> {
        if let opening = live[id]?.opening { return opening }
        let token = UUID()
        let opening = Task { try await reach(id, token) }
        // 上次没连上的，这次连上之前仍然不给她用
        live[id] = Entry(token: token, opening: opening, trouble: live[id]?.trouble, usedAt: Date())
        return opening
    }

    private func reach(_ id: String, _ token: UUID) async throws -> any OutsideLink {
        let server = try find(id)
        let isMine = { self.live[id]?.token == token }
        do {
            let values = server.secrets.isEmpty ? [:] : try vault.read(id)
            let link = try await open(LinkOrder(how: server.how, secrets: server.secrets, values: values, isLegacy: server.isLegacy))
            // 等的时候被关掉、删掉了
            guard isMine() else {
                link.close()
                throw ToolError("对方刚把这个工具关了")
            }
            try announcing {
                live[id] = Entry(token: token, link: link, usedAt: Date())
                try refresh(id, with: link)
            }
            return link
        } catch {
            guard isMine() else { throw error }
            let trouble = explain(error, server, hasKey: !server.secrets.isEmpty)
            log("外接工具 \(id) 没连上：\((error as? LinkError).map { "\($0.trouble)" } ?? "\(type(of: error))")")
            announcing {
                live[id]?.link?.close()
                live[id] = Entry(token: token, trouble: trouble, usedAt: Date())
            }
            throw NotConnected(errorDescription: trouble)
        }
    }

    /// 连上后对一遍清单：说明变了的，以前的「以后都行」不算数。偶尔给回空清单的，先不动，免得你挑好的全没了。
    private func refresh(_ id: String, with link: any OutsideLink) throws {
        let fresh = link.tools.prefix(Self.maxTools).compactMap(OutsideTool.init(raw:))
        let tools = fresh.isEmpty ? try find(id).tools : OutsideTool.merging(fresh, with: try find(id).tools)
        let next = servers.map { server in
            guard server.id == id else { return server }
            var next = server
            (next.tools, next.isLegacy) = (tools, link.isLegacy)
            return next
        }
        if next != servers { try save(next) }
    }

    /// 打开聊天窗时先连好，用的时候不用等；没连上的过一会儿再试。
    public func warm(now: Date = Date()) {
        for server in servers where server.isOn && !server.openTools.isEmpty {
            let entry = live[server.id]
            guard entry?.opening == nil, entry?.link?.isOpen != true else { continue }
            if let entry, entry.trouble != nil, now.timeIntervalSince(entry.usedAt) < Self.retryAfter { continue }
            opening(server.id)
        }
    }

    public func closeIfIdle(now: Date = Date()) {
        for (id, entry) in live where entry.link?.isOpen == true && now.timeIntervalSince(entry.usedAt) > Self.idle { hangUp(id) }
        if let trial, now.timeIntervalSince(trial.usedAt) > Self.idle { drop() }
    }

    private func hangUp(_ id: String) {
        let entry = live.removeValue(forKey: id)
        entry?.opening?.cancel()
        entry?.link?.close()
    }

    /// 「动手帮忙」关了：都断开。
    public func closeAll() {
        live.keys.forEach(hangUp)
        drop()
    }

    /// 退出桌宠：当场关掉，不留下程序，正在连的也算。
    public func quit() {
        closeAll()
        running.stopAll()
    }

    /// 设置里点「再连一次」。
    public func retry(_ id: String) { if live[id]?.link?.isOpen != true { opening(id) } }

    public func state(of server: OutsideServer) -> State {
        guard server.isOn else { return .off }
        guard let entry = live[server.id] else { return .on }
        return entry.opening != nil ? .opening : entry.trouble.map(State.down) ?? .on
    }
}

// MARK: 接新的、改、删

extension OutsideTools {
    /// 先连一次看看有哪些工具，还不算接上。连上后 `candidate` 就是它。
    public func tryOut(name: String, how: ServerHow, secrets: [ServerDraft.Filled]) async throws {
        guard how.isValid else { throw ToolError(L("这行命令不完整，看看是不是少复制了")) }
        guard servers.count < Self.maxServers else { throw ToolError(L("最多接 {count} 个，先删掉不用的", ["count": "\(Self.maxServers)"])) }
        drop()
        let mine = Trial(usedAt: Date())
        trial = mine
        let given = secrets.map { ($0.secret, $0.value.trimmingCharacters(in: .whitespacesAndNewlines)) }
        let values = Dictionary(given.filter { !$0.1.isEmpty }.map { ($0.0.slot, $0.1) }) { $1 }
        let isMine = { self.trial?.token == mine.token }
        let link: any OutsideLink
        do { link = try await open(LinkOrder(how: how, secrets: given.map(\.0), values: values)) } catch {
            if isMine() { trial = nil }
            guard !Task.isCancelled, let error = error as? LinkError else { throw error }
            throw ToolError(error.explained(for: how, hasKey: !values.isEmpty))
        }
        guard isMine(), !Task.isCancelled else {
            link.close()
            throw CancellationError()
        }
        trial = Trial(token: mine.token, link: link, values: values, usedAt: Date())
        let tools = OutsideTool.firstChoice(link.tools.prefix(Self.maxTools).compactMap(OutsideTool.init(raw:)), room: OutsideTool.maxOpen - openCount)
        guard !tools.isEmpty else {
            drop()
            throw ToolError(L("连上了，可它一个工具都没有"))
        }
        let typed = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxName))
        let label = typed.isEmpty ? L("外接工具") : typed
        candidate = OutsideServer(id: OutsideServer.id(for: label, taken: servers.map(\.id)), name: label, how: how, secrets: given.map(\.0), isLegacy: link.isLegacy, tools: tools)
    }

    /// 挑好了，正式接上。
    public func keep(_ tools: [OutsideTool]) throws {
        guard var server = candidate, let trial else { throw ToolError(L("连接已经断了，再连一次")) }
        server.tools = tools
        try checkRoom(servers + [server])
        // 以前同一个编号留下的密钥，不能带给新接的这家
        if trial.values.isEmpty { try vault.remove(server.id) } else { try vault.save(server.id, trial.values) }
        try announcing {
            try save(servers + [server])
            if trial.link?.isOpen == true { live[server.id] = Entry(link: trial.link, usedAt: Date()) }
        }
        (self.trial, candidate) = (nil, nil)
    }

    /// 不接了。
    public func drop() {
        trial?.link?.close()
        (trial, candidate) = (nil, nil)
    }

    public var openCount: Int { Self.countOpen(servers) }

    private static func countOpen(_ servers: [OutsideServer]) -> Int { servers.filter(\.isOn).reduce(0) { $0 + $1.openTools.count } }

    private func checkRoom(_ next: [OutsideServer]) throws {
        guard Self.countOpen(next) <= OutsideTool.maxOpen else { throw ToolError(L("一共最多开 {count} 个外接工具，先关掉几个", ["count": "\(OutsideTool.maxOpen)"])) }
    }

    private func edit(_ id: String, _ change: (inout OutsideServer) -> Void) throws {
        var server = try find(id)
        change(&server)
        let next = servers.map { $0.id == id ? server : $0 }
        // 本来就超了的（手改过文件），至少让你往下关
        if Self.countOpen(next) > openCount { try checkRoom(next) }
        try announcing { try save(next) }
        if !server.isOn { hangUp(id) }
    }

    public func setOn(_ isOn: Bool, server id: String) throws { try edit(id) { $0.isOn = isOn } }

    public func setOn(_ isOn: Bool, of tool: String, in id: String) throws { try editTool(tool, in: id) { $0.isOn = isOn } }
    public func setMode(_ mode: OutsideTool.Mode, of tool: String, in id: String) throws { try editTool(tool, in: id) { $0.mode = mode } }

    /// 在设置里挑好了一起存。挑的时候说明正好变了的，「以后都行」不算数
    public func arrange(_ tools: [OutsideTool], in id: String) throws {
        let chosen = Dictionary(tools.map { ($0.name, $0) }) { first, _ in first }
        try edit(id) { server in
            server.tools = server.tools.map { tool in
                guard let choice = chosen[tool.name] else { return tool }
                var next = tool
                (next.isOn, next.mode) = (choice.isOn, choice.print == tool.print ? choice.mode : .ask)
                return next
            }
        }
    }

    private func editTool(_ name: String, in id: String, _ change: (inout OutsideTool) -> Void) throws {
        try edit(id) { server in
            server.tools = server.tools.map { tool in
                guard tool.name == name else { return tool }
                var next = tool
                change(&next)
                return next
            }
        }
    }

    public func remove(_ id: String) throws {
        let server = try find(id)
        hangUp(id)
        try announcing { try save(servers.filter { $0.id != id }) }
        if !server.secrets.isEmpty { try vault.remove(id) }
    }
}
