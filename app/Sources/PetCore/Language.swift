import Foundation
import Synchronization

/// 界面语言。源文字就是简体中文，别的语言按原文查表；表在 `Assets/Languages`，Mac 和 Windows 共用一份。
public enum Language: String, CaseIterable, Sendable {
    case zhHans = "zh-Hans", zhHant = "zh-Hant", en, ja

    /// 设置里“跟随系统”存的值
    public static let automatic = "auto"

    /// 界面和提示词眼下用的语言
    public static var current: Language { Translator.current.language }

    /// 用户选的语言。写提示词时 `current` 会临时换回原文，这个不变
    static var chosen: Language { Translator.current.chosen }

    /// 各自的自称，不翻译
    public var ownName: String {
        switch self {
        case .zhHans: "简体中文"
        case .zhHant: "繁體中文"
        case .en: "English"
        case .ja: "日本語"
        }
    }

    /// 写数字用的
    public var locale: Locale { Locale(identifier: rawValue) }

    /// 设置文件可能被手改过，认不出的当成跟随系统
    static func tidy(_ choice: String) -> String { Language(rawValue: choice) == nil ? automatic : choice }

    /// `choice` 是 `auto` 或某个编号。跟随系统时按系统的语言顺序找第一个会说的，都不会就用英语。
    public static func resolve(_ choice: String, preferred: [String] = Locale.preferredLanguages) -> Language {
        Language(rawValue: choice) ?? preferred.lazy.compactMap(spoken).first ?? .en
    }

    /// `zh-Hant-TW`、`zh-HK`、`en-GB` 这类系统写法；写明了简繁就听它的，没写再看地区
    private static func spoken(by tag: String) -> Language? {
        let parts = tag.lowercased().split { $0 == "-" || $0 == "_" }.map(String.init)
        guard parts.first == "zh" else { return parts.first.flatMap(Language.init) }
        if parts.contains("hans") { return .zhHans }
        return parts.contains { ["hant", "tw", "hk", "mo"].contains($0) } ? .zhHant : .zhHans
    }

    /// 换成这种语言。没有表、缺了条目都用原文；表写坏了也照样换过去，再把错误报出来。
    public static func use(_ language: Language, tables folder: URL) throws {
        Translator.use(Translator(language: language))
        Translator.use(Translator(language: language, table: try table(of: language, in: folder)))
    }

    static func table(of language: Language, in folder: URL) throws -> [String: String] {
        let file = folder.appending(path: "\(language.rawValue).json")
        guard language != .zhHans, FileManager.default.fileExists(atPath: file.path) else { return [:] }
        return try JSONDecoder().decode([String: String].self, from: Data(contentsOf: file))
    }

    /// 英文、日文同样的意思要更多字母，字数限制跟着放宽
    public func roomy(_ limit: Int) -> Int {
        switch self {
        case .zhHans, .zhHant: limit
        case .en: limit * 5 / 2
        case .ja: limit * 3 / 2
        }
    }
}

/// 换成当前语言；没翻到的用原文。`{名字}` 是要填进去的内容。
/// `source` 必须直接写成字面量，不能拼接也不能插值，测试靠它找齐要翻译的原文。
public func L(_ source: String, _ values: [String: String] = [:]) -> String { Translator.current.text(source, values) }

/// 几个短语连成一句
public func joinedPhrases(_ parts: [String]) -> String { parts.joined(separator: L("，")) }

/// 给模型看的话都用原文写，里面顺带用到的日期、节日名、时长也跟着用原文。
public func inSourceText<T>(_ work: () throws -> T) rethrows -> T { try Translator.$scoped.withValue(Translator(chosen: .chosen), operation: work) }

struct Translator: Sendable {
    let language: Language
    let table: [String: String]
    let chosen: Language

    init(language: Language = .zhHans, table: [String: String] = [:], chosen: Language? = nil) {
        (self.language, self.table, self.chosen) = (language, table, chosen ?? language)
    }

    /// 只在一小段里换的语言
    @TaskLocal static var scoped: Translator?
    private static let shared = Mutex(Translator())

    static var current: Translator { scoped ?? shared.withLock { $0 } }
    static func use(_ next: Translator) { shared.withLock { $0 = next } }

    func text(_ source: String, _ values: [String: String]) -> String {
        let text = table[source] ?? source
        return values.isEmpty ? text : Self.filling(text, values)
    }

    /// 只扫一遍：填进去的内容里带花括号，也不会再被替换。不认识的占位符原样留着。
    static func filling(_ text: String, _ values: [String: String]) -> String {
        text.replacing(/\{([A-Za-z]+)\}/) { values[String($0.output.1)] ?? String($0.output.0) }
    }
}
