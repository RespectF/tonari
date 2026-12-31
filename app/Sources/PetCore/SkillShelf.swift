import Foundation
import Observation

/// 你教她的做法（skill）。加进来时复制一份说明文字，脚本不复制也不运行。
@MainActor
@Observable
public final class SkillShelf {
    /// 在 Claude Code、Codex 里找到的一个
    public struct Found: Identifiable, Sendable {
        public let name: String
        public let summary: String
        public let from: String
        public let folder: URL
        public let hasScripts: Bool

        public var id: String { name }

        public init(name: String, summary: String, from: String, folder: URL, hasScripts: Bool) { (self.name, self.summary, self.from, self.folder, self.hasScripts) = (name, summary, from, folder, hasScripts) }
    }

    private nonisolated static let (maxFiles, maxBytes, maxDepth, maxFound, maxSeen) = (60, 300_000, 4, 300, 1000)
    private nonisolated static let main = "SKILL.md"

    public private(set) var skills: [Skill] = []
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let folder: URL
    @ObservationIgnored private let places: [(from: String, folder: URL)]
    @ObservationIgnored public var onChange: (() -> Void)?

    /// `home` 是你的个人文件夹，从里面找 Claude Code、Codex 已有的。
    public init(paths: PetPaths, home: URL = URL(fileURLWithPath: NSHomeDirectory()), environment: [String: String] = ProcessInfo.processInfo.environment, log: (String) -> Void = { _ in }) {
        (file, folder) = (paths.skillList, paths.skills)
        let root = { (name: String, usual: String) in environment[name].map { URL(fileURLWithPath: $0) } ?? home.appending(path: usual) }
        places = [("Claude Code", root("CLAUDE_CONFIG_DIR", ".claude")), ("Codex", root("CODEX_HOME", ".codex")), ("Codex", home.appending(path: ".agents"))].map { ($0.0, $0.1.appending(path: "skills")) }
        skills = SavedList.read(Skill.self, from: file, where: \.isValid, log: log)
    }

    public var active: [Skill] { skills.filter(\.isOn) }

    private func find(_ name: String) throws -> Skill {
        guard let skill = skills.first(where: { $0.name == name }) else { throw ToolError(L("没有这个做法，可能已经删掉了")) }
        return skill
    }

    private func save(_ next: [Skill]) throws {
        try SavedList.write(next, to: file)
        let before = active
        skills = next
        if active != before { onChange?() }
    }

    // MARK: 找现成的

    /// 只读每个文件夹里的 `SKILL.md`。
    public func candidates() async -> [Found] {
        let places = places
        return await Task.detached { Self.search(places) }.value
    }

    private nonisolated static func search(_ places: [(from: String, folder: URL)]) -> [Found] {
        var known: Set<String> = []
        return places.flatMap { place in
            let names = ((try? FileManager.default.contentsOfDirectory(atPath: place.folder.path)) ?? []).filter { !$0.hasPrefix(".") }.sorted().prefix(maxFound)
            return names.compactMap { name -> Found? in
                let folder = place.folder.appending(path: name)
                guard let page = try? page(in: folder), known.insert(page.name).inserted else { return nil }
                return Found(name: page.name, summary: String(page.summary.prefix(200)), from: place.from, folder: folder, hasScripts: files(in: folder).contains(where: Skill.isScript))
            }
        }
    }

    /// 只认真正的文件：是快捷链接的话，可能指着你别处的文件
    private nonisolated static func mainFile(in folder: URL) -> String? {
        try? FileManager.default.contentsOfDirectory(atPath: folder.path).first {
            $0.lowercased() == main.lowercased() && (try? folder.appending(path: $0).resourceValues(forKeys: [.isSymbolicLinkKey]))?.isSymbolicLink == false
        }
    }

    private nonisolated static func page(in folder: URL) throws -> Skill.Page? {
        guard let main = mainFile(in: folder) else { throw ToolError(L("这个文件夹里没有 SKILL.md，换一个")) }
        let file = folder.appending(path: main)
        guard size(of: file) <= maxBytes, let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
        return Skill.parse(text, folder: folder.lastPathComponent)
    }

    private nonisolated static func size(of file: URL) -> Int { (try? file.resolvingSymlinksInPath().resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? .max }

    /// 文件夹里的全部文件（相对路径）。隐藏的和快捷链接不看，免得顺着链接读到别处；文件夹自己是快捷链接的可以。
    private nonisolated static func files(in root: URL, under path: String = "", depth: Int = 0) -> [String] {
        let here = path.isEmpty ? root.resolvingSymlinksInPath() : root.appending(path: path)
        let items = (try? FileManager.default.contentsOfDirectory(at: here, includingPropertiesForKeys: [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey], options: .skipsHiddenFiles)) ?? []
        return Array(items.sorted { $0.lastPathComponent < $1.lastPathComponent }.flatMap { item -> [String] in
            let kind = try? item.resourceValues(forKeys: [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey])
            let name = path.isEmpty ? item.lastPathComponent : "\(path)/\(item.lastPathComponent)"
            guard kind?.isSymbolicLink != true, item.lastPathComponent != "node_modules" else { return [] }
            if kind?.isDirectory == true { return depth < maxDepth ? files(in: root, under: name, depth: depth + 1) : [] }
            return kind?.isRegularFile == true ? [name] : []
        }.prefix(maxSeen))
    }

    // MARK: 教、改、忘

    /// 把一个文件夹里的说明复制过来；同名的换成新的。返回做法的名字。
    @discardableResult
    public func teach(from source: URL) throws -> String {
        guard let page = try Self.page(in: source), let main = Self.mainFile(in: source) else { throw ToolError(L("这份 SKILL.md 读不出来，看看里面有没有内容")) }
        let old = skills.first { $0.name == page.name }
        guard old != nil || skills.count < Skill.maxCount else { throw ToolError(L("最多教 {count} 样，先删掉不用的", ["count": "\(Skill.maxCount)"])) }
        let id = String(UUID().uuidString.prefix(8)).lowercased()
        let target = folder.appending(path: id)
        do {
            let all = Self.files(in: source)
            let files = try all.filter { $0 != main && Skill.isReadable($0) && Self.size(of: source.appending(path: $0)) <= Self.maxBytes }.prefix(Self.maxFiles).map { try Self.copy($0, as: $0, from: source, to: target) }
            _ = try Self.copy(main, as: Self.main, from: source, to: target)
            try save(skills.filter { $0 != old } + [Skill(id: id, name: page.name, summary: page.summary, hasScripts: all.contains(where: Skill.isScript), files: files)])
        } catch {
            try? FileManager.default.removeItem(at: target)
            throw error
        }
        if let old { discard(old) }
        return page.name
    }

    /// 只搬文字内容，权限和别的标记不带
    private static func copy(_ name: String, as newName: String, from source: URL, to target: URL) throws -> String {
        let file = target.appending(path: newName)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try Data(contentsOf: source.appending(path: name)).write(to: file)
        return newName
    }

    private func discard(_ skill: Skill) { try? FileManager.default.removeItem(at: folder.appending(path: skill.id)) }

    public func setOn(_ isOn: Bool, _ name: String) throws {
        _ = try find(name)
        try save(skills.map { skill in
            guard skill.name == name else { return skill }
            var next = skill
            next.isOn = isOn
            return next
        })
    }

    public func remove(_ name: String) throws {
        let skill = try find(name)
        try save(skills.filter { $0 != skill })
        discard(skill)
    }

    // MARK: 读

    private func text(_ file: String, of skill: Skill) throws -> String { try String(contentsOf: folder.appending(path: skill.id).appending(path: file), encoding: .utf8) }

    public func body(of name: String) throws -> String { Skill.parse(try text(Self.main, of: find(name)), folder: name)?.body ?? "" }

    /// 她翻做法：只能翻教过的、开着的，和当时复制过来的那几个文件。
    public func read(_ name: String, file: String = "") throws -> String {
        guard let skill = active.first(where: { $0.name == name }) else { throw ToolError("没学过「\(name)」这个做法") }
        if file.isEmpty || file == Self.main { return skill.lesson(try body(of: name)) }
        guard skill.files.contains(file) else { throw ToolError("「\(name)」里没有 \(file)，能翻的有：\(skill.files.isEmpty ? "只有正文" : skill.files.joined(separator: "、"))") }
        return Skill.cut(ToolCall.visible(try text(file, of: skill)))
    }
}
