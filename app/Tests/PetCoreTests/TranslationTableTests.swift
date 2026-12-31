import Foundation
import Testing
@testable import PetCore

/// 扫源码里的 `L("…")`，和翻译表对一遍：写法对不对、有没有漏翻、占位符一不一样。
@Suite struct TranslationTableTests {
    private static let app = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    private static let sources: [(name: String, text: String)] = {
        let files = FileManager.default.enumerator(at: app.appending(path: "Sources"), includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []
        return files.filter { $0.pathExtension == "swift" }.compactMap { file in (try? String(contentsOf: file, encoding: .utf8)).map { (file.lastPathComponent, $0) } }
    }()

    private static let keys: Set<String> = Set(sources.flatMap { file in
        file.text.matches(of: /\bL\("((?:[^"\\]|\\.)*)"/).map { String($0.output.1).replacingOccurrences(of: "\\n", with: "\n").replacingOccurrences(of: "\\\"", with: "\"") }
    })

    private static func placeholders(_ text: String) -> Set<String> { Set(text.matches(of: /\{([A-Za-z]+)\}/).map { String($0.output.1) }) }

    @Test func keysAreLiterals() {
        #expect(Self.keys.count > 300)
        for file in Self.sources where file.name != "Language.swift" {
            for line in file.text.split(separator: "\n") where line.contains(/\bL\((?!")/) { Issue.record("\(file.name) 里有不是字面量的 L()：\(line.trimmingCharacters(in: .whitespaces))") }
        }
        for key in Self.keys where key.contains("\\(") { Issue.record("不能插值：\(key)") }
    }

    /// 表由别处补，还没有的语言先跳过
    @Test(arguments: [Language.zhHant, .en, .ja]) func tablesCoverEveryKey(_ language: Language) throws {
        let file = Self.app.appending(path: "Assets/Languages/\(language.rawValue).json")
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        let table = try JSONDecoder().decode([String: String].self, from: Data(contentsOf: file))
        let missing = Self.keys.filter { table[$0]?.isEmpty != false }.sorted()
        #expect(missing.isEmpty, "\(language.rawValue) 还缺 \(missing.count) 句：\(missing.joined(separator: " / "))")
        for (source, text) in table where Self.keys.contains(source) { #expect(Self.placeholders(source) == Self.placeholders(text), "占位符对不上：\(source) → \(text)") }
    }
}
