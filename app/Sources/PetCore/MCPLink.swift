import Foundation
import Synchronization

/// 连上的一家外接服务；自检和测试时换成假的。
public protocol OutsideLink: AnyObject, Sendable {
    /// 它给的工具，原样
    var tools: [JSONValue] { get }
    /// 只会旧版协议，记下来，下次直接按旧版连
    var isLegacy: Bool { get }
    var isOpen: Bool { get }
    /// 办一件事。没办成抛 `LinkError`，取消了抛 `CancellationError`
    func call(_ name: String, _ input: JSONValue) async throws -> JSONValue
    func close()
}

/// 要连哪家、怎么连。
public struct LinkOrder: Sendable {
    public let how: ServerHow
    public let secrets: [ServerSecret]
    /// 密钥，按 `ServerSecret.slot` 取
    public let values: [String: String]
    public let isLegacy: Bool

    public init(how: ServerHow, secrets: [ServerSecret] = [], values: [String: String] = [:], isLegacy: Bool = false) {
        (self.how, self.secrets, self.values, self.isLegacy) = (how, secrets, values, isLegacy)
    }

    public var hasKey: Bool { values.contains { !$0.value.isEmpty } }
}

/// 一家 MCP 服务的连接。先试新版协议，不会的再按旧版握手。
public final class MCPLink: OutsideLink {
    public struct Patience: Sendable {
        /// 问它会不会新版，等这么久没回就当它不会
        let probe: Duration
        /// 第一次用 npx、uvx 启动时要先下载，得等久一点
        let connect: Duration
        let call: Duration

        public init(probe: Duration = .seconds(8), connect: Duration = .seconds(90), call: Duration = .seconds(90)) { (self.probe, self.connect, self.call) = (probe, connect, call) }
    }

    private static let maxPages = 20

    public let tools: [JSONValue]
    public let isLegacy: Bool
    private let wire: any ServerWire
    private let secrets: [String]
    private let patience: Patience
    private let count: Mutex<Int>

    public var isOpen: Bool { wire.isOpen }

    private init(tools: [JSONValue], isLegacy: Bool, wire: any ServerWire, secrets: [String], patience: Patience, count: Int) {
        (self.tools, self.isLegacy, self.wire, self.secrets, self.patience) = (tools, isLegacy, wire, secrets, patience)
        self.count = Mutex(count)
    }

    // MARK: 连

    /// 先按上次的版本试，不行再换另一种；要登录、没有这个程序这类换了也没用的，直接报错。
    public static func open(_ order: LinkOrder, setting: ProgramSetting, patience: Patience = Patience()) async throws -> MCPLink {
        let secrets = Array(order.values.values)
        do {
            do { return try await attempt(order, setting, patience, asksFirst: !order.isLegacy) } catch let error as LinkError {
                guard !error.isSettled else { throw error }
                do { return try await attempt(order, setting, patience, asksFirst: order.isLegacy) } catch is LinkError { throw error }
            }
        } catch let error as LinkError { throw error.masked(secrets) }
    }

    /// `asksFirst` 是先问它会不会新版；不问就直接按旧版握手。
    private static func attempt(_ order: LinkOrder, _ setting: ProgramSetting, _ patience: Patience, asksFirst: Bool) async throws -> MCPLink {
        let wire = try await makeWire(order, setting)
        do {
            let isModern = asksFirst ? try await isModern(wire, order.how, patience) : false
            if !isModern { try await shakeHands(wire, patience) }
            let (tools, count) = try await list(wire, isModern: isModern, patience)
            return MCPLink(tools: tools, isLegacy: !isModern, wire: wire, secrets: Array(order.values.values), patience: patience, count: count)
        } catch {
            wire.close()
            throw error
        }
    }

    private static func makeWire(_ order: LinkOrder, _ setting: ProgramSetting) async throws -> any ServerWire {
        switch order.how {
        case let .web(url): return WebWire(url: url, secrets: order.secrets, values: order.values)
        case let .program(command, arguments):
            let own = Dictionary(order.secrets.compactMap { item in order.values[item.slot].flatMap { item.place == .env && !$0.isEmpty ? (item.name, $0) : nil } }) { $1 }
            let (path, environment) = try await setting.launch(command, adding: own)
            return try ProgramWire(path: path, arguments: ServerDraft.filling(arguments, with: order.values), folder: setting.folder, environment: environment, running: setting.running)
        }
    }

    /// 旧版的不认识这句话：有的报错，有的不理，有的干脆退出（那就由外面重开一次）。
    private static func isModern(_ wire: any ServerWire, _ how: ServerHow, _ patience: Patience) async throws -> Bool {
        do { return OutsideTalk.isModern(try await wire.ask(OutsideTalk.request("server/discover", id: 1, isModern: true), timeout: how.isLocal ? patience.probe : patience.connect)) } catch let error as LinkError {
            let isOld = error.trouble == .refused || error.trouble == .nothing || (how.isLocal && error.trouble == .slow)
            guard isOld else { throw error }
            return false
        }
    }

    private static func shakeHands(_ wire: any ServerWire, _ patience: Patience) async throws {
        let welcome = try await wire.ask(OutsideTalk.hello(id: 2), timeout: patience.connect)
        guard let version = OutsideTalk.agreed(welcome) else { throw LinkError(.refused, "protocol \(welcome["protocolVersion"]?.text ?? "?")") }
        wire.settle(on: version)
        try await wire.tell(OutsideTalk.note("notifications/initialized"))
    }

    /// 工具多的会分几页给。
    private static func list(_ wire: any ServerWire, isModern: Bool, _ patience: Patience) async throws -> (tools: [JSONValue], count: Int) {
        var (tools, cursor, count) = ([JSONValue](), JSONValue?.none, 2)
        repeat {
            count += 1
            let page = try await wire.ask(OutsideTalk.request("tools/list", id: count, params: cursor.map { ["cursor": $0] } ?? [:], isModern: isModern), timeout: patience.connect)
            tools += page["tools"]?.list ?? []
            cursor = page["nextCursor"].flatMap { $0.text == nil ? nil : $0 }
        } while cursor != nil && count < maxPages + 2
        return (tools, count)
    }

    // MARK: 用

    public func call(_ name: String, _ input: JSONValue) async throws -> JSONValue {
        let id = count.withLock { $0 += 1; return $0 }
        let schema = tools.first { $0["name"]?.text == name }?["inputSchema"]
        do {
            let result = try await wire.ask(OutsideTalk.request("tools/call", id: id, params: ["name": .string(name), "arguments": input], isModern: !isLegacy, schema: schema), timeout: patience.call)
            guard result["resultType"]?.text != "input_required" else { throw LinkError(.asksMore) }
            return result
        } catch let error as LinkError { throw error.masked(secrets) }
    }

    public func close() { wire.close() }
}
