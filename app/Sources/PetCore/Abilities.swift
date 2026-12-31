import Foundation
import Observation

/// 她要办的一件自带工具以外的事：该不该问、怎么办、办完记什么。
public struct AbilityJob {
    public struct Outcome: Equatable, Sendable {
        /// 给模型看的
        public let text: String
        /// 给你看的
        public let plain: String
        public let isError: Bool
        /// 说不准会不会带回外面的内容、做完才知道的，用这个说
        public let isOutside: Bool

        public init(text: String, plain: String, isError: Bool, isOutside: Bool = false) { (self.text, self.plain, self.isError, self.isOutside) = (text, plain, isError, isOutside) }
    }

    /// nil 是不用问
    public let question: ToolQuestion?
    /// 不用问、但会改东西的：在后台办时正好断在动手那一下，拿这张卡片问你要不要再做
    public let again: ToolQuestion?
    public let activity: String
    /// 带回来的是不是外面的内容。做法也是别处拿来的文字，一样算
    public let isOutside: Bool
    /// 你点了「以后都行」
    public let always: @MainActor () throws -> Void
    public let run: @MainActor () async throws -> Outcome
    /// 聊天里留的那行小字，和点开能看的
    public let note: @MainActor (Outcome) -> (text: String, trace: ChatMessage.Trace)

    public init(question: ToolQuestion?, again: ToolQuestion? = nil, activity: String, isOutside: Bool, always: @escaping @MainActor () throws -> Void, run: @escaping @MainActor () async throws -> Outcome, note: @escaping @MainActor (Outcome) -> (text: String, trace: ChatMessage.Trace)) {
        (self.question, self.again, self.activity, self.isOutside, self.always, self.run, self.note) = (question, again, activity, isOutside, always, run, note)
    }
}

/// 「本事」：你接的外面的工具，加上你教的做法。「动手帮忙」关着时全停。
@MainActor
public final class Abilities {
    public let outside: OutsideTools
    public let shelf: SkillShelf
    private let isOn: () -> Bool

    public init(outside: OutsideTools, shelf: SkillShelf, isOn: @escaping () -> Bool) { (self.outside, self.shelf, self.isOn) = (outside, shelf, isOn) }

    /// 会的变了
    public func onChange(_ work: @escaping () -> Void) { (outside.onChange, shelf.onChange) = (work, work) }

    private var all: [ToolDefinition] { (shelf.active.isEmpty ? [] : [Skill.reader]) + outside.definitions }
    /// 自带工具以外，这段对话还能用的
    public var definitions: [ToolDefinition] { isOn() ? all : [] }
    /// 定时的事里能挑的
    public var extras: [ScheduleChoice] {
        guard isOn() else { return [] }
        return (shelf.active.isEmpty ? [] : [ScheduleChoice(name: Skill.reader.name, label: L("翻教过的做法"), detail: L("只读说明，不运行里面的脚本"))]) + outside.extras
    }
    /// 写进提示词的
    public var lines: [String] { isOn() ? Skill.lines(shelf.active) : [] }
    /// 输入框里打 `/` 时能挑的
    public var callable: [Skill] { isOn() ? shelf.active : [] }
    /// 每句话要多带多少字的说明
    public var weight: Int { (all.isEmpty ? 0 : JSONValue(any: all.map(\.mcp)).encoded().count) + Skill.lines(shelf.active).joined(separator: "\n").count }

    /// 认得的工具返回怎么办，不认得返回 nil。
    public func job(_ name: String, _ arguments: JSONValue, hasOutsideContent: Bool) throws -> AbilityJob? {
        guard isOn() else { return nil }
        return try name == Skill.reader.name ? lookUp(arguments) : outside.job(name, arguments, hasOutsideContent: hasOutsideContent)
    }

    private func lookUp(_ arguments: JSONValue) throws -> AbilityJob {
        let (name, file) = (Self.word(arguments["name"]), Self.word(arguments["file"]))
        guard !name.isEmpty else { throw ToolError("缺少参数 name") }
        return AbilityJob(question: nil, activity: L("正在翻「{name}」…", ["name": name]), isOutside: true) {} run: { [shelf] in
            let text = try shelf.read(name, file: file)
            return AbilityJob.Outcome(text: text, plain: file.isEmpty ? try shelf.body(of: name) : text, isError: false)
        } note: { outcome in
            (L("翻了「{name}」", ["name": name]), .init(sent: file.isEmpty ? L("{name} 的说明", ["name": name]) : file, got: OutsideResult.kept(outcome.plain)))
        }
    }

    private static func word(_ value: JSONValue?) -> String {
        let text = ToolCall.visible(value?.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return text.hasPrefix("/") ? String(text.dropFirst()) : text
    }

    /// 聊天里打了 `/名字`：直接把正文附在这句话后面。
    public func lesson(for raw: String) throws -> String? {
        guard let skill = Skill.called(in: raw, from: callable) else { return nil }
        return "对方点名要用这个做法。\n\(try shelf.read(skill.name))"
    }
}

/// 存成 JSON 的一张清单。可能被手改过：不成样子的那几条先不要，原文件留个底；整个读不出来就改名留底。
enum SavedList {
    static func read<Item: Decodable>(_ type: Item.Type, from file: URL, where isValid: (Item) -> Bool, log: (String) -> Void) -> [Item] {
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        do {
            guard let rows = try JSONValue(parsing: Data(contentsOf: file)).list else { throw CocoaError(.fileReadCorruptFile) }
            let items = rows.compactMap { try? JSONDecoder().decode(Item.self, from: Data($0.encoded().utf8)) }.filter(isValid)
            if items.count < rows.count {
                log("\(file.lastPathComponent) 里有 \(rows.count - items.count) 条看不懂，没有用上")
                let copy = file.deletingPathExtension().appendingPathExtension("partly.json")
                try? FileManager.default.removeItem(at: copy)
                try? FileManager.default.copyItem(at: file, to: copy)
            }
            return items
        } catch {
            log("\(file.lastPathComponent) 读不出来：\(error)")
            let backup = file.deletingPathExtension().appendingPathExtension("broken-\(Int(Date().timeIntervalSince1970)).json")
            try? FileManager.default.moveItem(at: file, to: backup)
            return []
        }
    }

    static func write(_ items: [some Encodable], to file: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .prettyPrinted, .withoutEscapingSlashes]
        try encoder.encode(items).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }
}
