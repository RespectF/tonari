import AppKit
import Observation
import PetCore

/// 「本事」那一页眼下停在哪、正在填什么。
@MainActor
@Observable
final class AbilityDesk {
    enum Page: Hashable {
        case list, adding, picking, server(String), shelf, skill(String)
    }

    @ObservationIgnored let abilities: Abilities
    private(set) var page = Page.list
    private(set) var problem: String?

    /// 贴进来的配置，和从里面读出来的
    var pasted = "" { didSet { if pasted != oldValue { understand() } } }
    private(set) var draft: ServerDraft?
    var name = ""
    var secrets: [ServerDraft.Filled] = []
    private(set) var isConnecting = false
    @ObservationIgnored private var connecting: Task<Void, Never>?

    /// 正在挑、正在改的工具；点了按钮才算数
    private(set) var tools: [OutsideTool] = []
    /// 在 Claude Code、Codex 里找到的做法；nil 是还在找
    private(set) var found: [SkillShelf.Found]?
    var wanted: Set<String> = []

    init(abilities: Abilities) { self.abilities = abilities }

    private var outside: OutsideTools { abilities.outside }

    /// 换一页；接到一半的不要了。
    func go(_ next: Page) {
        if page == .adding || page == .picking { dropTrial() }
        (page, problem) = (next, nil)
        switch next {
        case let .server(id): tools = outside.servers.first { $0.id == id }?.tools ?? []
        case .shelf:
            (found, wanted) = (nil, [])
            Task { found = await abilities.shelf.candidates() }
        case .adding: understand()
        case .list: pasted = ""
        case .picking, .skill: break
        }
    }

    private func dropTrial() {
        connecting?.cancel()
        (connecting, isConnecting) = (nil, false)
        outside.drop()
    }

    /// 改动没存上就说一声。
    func attempt(_ work: () throws -> Void) {
        problem = nil
        do { try work() } catch { problem = error.localizedDescription }
    }

    /// 做成了才换页。
    private func finish(_ work: () throws -> Void) {
        attempt(work)
        if problem == nil { go(.list) }
    }

    // MARK: 接一个

    private func understand() {
        (draft, problem) = (nil, nil)
        do {
            guard let read = try ServerDraft.read(pasted) else { return }
            (draft, name, secrets) = (read, read.name, read.secrets)
        } catch { problem = error.localizedDescription }
    }

    func connect() {
        guard let draft, !isConnecting else { return }
        (isConnecting, problem) = (true, nil)
        connecting = Task {
            do {
                try await outside.tryOut(name: name, how: draft.how, secrets: secrets)
                guard !Task.isCancelled else { return }
                (page, tools) = (.picking, outside.candidate?.tools ?? [])
            } catch {
                // 自己点了「算了」的不用再说
                guard !Task.isCancelled else { return }
                problem = error.localizedDescription
            }
            isConnecting = false
        }
    }

    // MARK: 挑工具

    func change(_ name: String, _ edit: (inout OutsideTool) -> Void) {
        tools = tools.map { tool in
            guard tool.name == name else { return tool }
            var next = tool
            edit(&next)
            return next
        }
    }

    var openCount: Int { tools.filter(\.isOn).count }

    func keep() {
        attempt { try outside.keep(tools) }
        if problem == nil { (page, pasted) = (.list, "") }
    }

    func save(_ id: String) { finish { try outside.arrange(tools, in: id) } }
    func remove(_ id: String) { finish { try outside.remove(id) } }

    // MARK: 做法

    func teachWanted() { finish { try (found ?? []).filter { wanted.contains($0.name) }.forEach { try abilities.shelf.teach(from: $0.folder) } } }

    func teachFolder() {
        let panel = NSOpenPanel()
        (panel.canChooseDirectories, panel.canChooseFiles) = (true, false)
        panel.showsHiddenFiles = true
        panel.message = L("选一个带 SKILL.md 的文件夹")
        guard panel.runModal() == .OK, let folder = panel.url else { return }
        attempt { try abilities.shelf.teach(from: folder) }
    }

    func forget(_ name: String) { finish { try abilities.shelf.remove(name) } }

    // MARK: 截图用

    func preview(_ page: Page, tools: [OutsideTool] = [], found: [SkillShelf.Found]? = nil, problem: String? = nil, isConnecting: Bool = false) {
        (self.page, self.tools, self.found, self.problem, self.isConnecting) = (page, tools, found, problem, isConnecting)
    }
}
