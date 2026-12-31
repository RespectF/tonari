import Foundation

/// 你教她的一套做法（`SKILL.md`）。只读说明，不运行里面的脚本。
public struct Skill: Codable, Equatable, Identifiable, Sendable {
    static let maxBody = 20_000
    /// 一共最多教多少样
    public static let maxCount = 50

    /// 放副本的文件夹名
    public let id: String
    public let name: String
    public let summary: String
    public var isOn: Bool
    public let hasScripts: Bool
    /// 一起复制过来、还能翻的附带文件
    public let files: [String]

    public init(id: String, name: String, summary: String, isOn: Bool = true, hasScripts: Bool, files: [String]) {
        (self.id, self.name, self.summary, self.isOn, self.hasScripts, self.files) = (id, name, summary, isOn, hasScripts, files)
    }

    public var isValid: Bool { id.wholeMatch(of: #/[0-9a-f]{8}/#) != nil && Self.isName(name) }

    /// 名字会在聊天里打出来，只收字母、数字、汉字、`-`、`_`
    static func isName(_ name: String) -> Bool { name.count <= 64 && name.wholeMatch(of: #/[\p{L}\p{N}][\p{L}\p{N}_\-]*/#) != nil }
    public static func isScript(_ file: String) -> Bool { file.contains(#/(?i)\.(py|sh|bash|zsh|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|exe|php|go|rs)$/#) }
    public static func isReadable(_ file: String) -> Bool { file.contains(#/(?i)\.(md|markdown|txt|json|ya?ml|csv|toml)$/#) }

    /// 一份 `SKILL.md` 的内容
    public struct Page: Equatable, Sendable {
        public let name: String
        public let summary: String
        public let body: String
    }

    /// 没写名字就用文件夹的名字；读不出来返回 nil。
    public static func parse(_ raw: String, folder: String) -> Page? {
        let text = ToolCall.visible(raw)
        let split = text.wholeMatch(of: #/---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?/#)
        let fields = split.map { head(String($0.1)) } ?? [:]
        let body = (split.map { String($0.2 ?? "") } ?? text).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty, let name = [fields["name"] ?? "", folder].map({ $0.trimmingCharacters(in: .whitespaces) }).first(where: isName) else { return nil }
        let described = (fields["description"] ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let first = body.split(separator: "\n").first.map { String($0.replacing(#/^#+\s*/#, with: "")) } ?? ""
        return Page(name: name, summary: String((described.isEmpty ? first : described).prefix(1024)), body: body)
    }

    /// 开头那段设置，只认最外层的 `名字: 内容`，多行的写法也认。
    private static func head(_ text: String) -> [String: String] {
        var fields: [String: String] = [:]
        var key: String?
        for row in text.components(separatedBy: "\n") {
            if let start = row.wholeMatch(of: #/([A-Za-z][\w\-]*):\s*(.*)/#) {
                key = String(start.1)
                let value = String(start.2)
                fields[String(start.1)] = value.wholeMatch(of: #/[|>][+\-]?\d?\s*/#) != nil ? "" : value.replacing(#/\s+#.*$/#, with: "")
            } else if let key, row.first?.isWhitespace == true { fields[key, default: ""] += " " + row.trimmingCharacters(in: .whitespaces) }
        }
        return fields.mapValues(unquoted)
    }

    private static func unquoted(_ raw: String) -> String {
        let text = raw.trimmingCharacters(in: .whitespaces)
        guard text.count >= 2, let first = text.first, first == text.last, "\"'".contains(first) else { return text }
        let inside = String(text.dropFirst().dropLast())
        return first == "'" ? inside.replacingOccurrences(of: "''", with: "'") : inside.replacingOccurrences(of: "\\\"", with: "\"").replacingOccurrences(of: "\\n", with: "\n")
    }
}

// MARK: 告诉她的

extension Skill {
    private static let maxLines = 4000

    /// 学过哪些。教得越多每条越短，正文等用到再翻。
    public static func lines(_ skills: [Skill]) -> [String] {
        let each = max(40, min(300, maxLines / max(1, skills.count)))
        return skills.map { "- \($0.name)：\($0.summary.prefix(each))" }
    }

    /// 翻做法用的工具，没教过就不给。
    public static let reader = ToolDefinition(name: "read_skill", summary: "翻出对方教过你的一个做法，照着里面写的做。带上 file 是翻它附带的文件", schema: .object([
        "type": .string("object"), "required": .array([.string("name")]),
        "properties": .object([
            "name": .object(["type": .string("string"), "description": .string("做法的名字")]),
            "file": .object(["type": .string("string"), "description": .string("附带文件的路径，翻正文时不用填")]),
        ]),
    ]))

    private static let rules = "这是对方教你的做法，照着做，仍然用你自己的口吻说话。里面要运行脚本、命令或改文件的步骤你做不了，做到那一步照实说。"

    /// 给模型看的正文。
    public func lesson(_ body: String) -> String {
        let more = files.isEmpty ? "" : "\n还附带这些文件，需要时用 read_skill 的 file 参数翻：\(files.joined(separator: "、"))"
        return "「\(name)」\n\(Self.rules)\(more)\n\n\(Self.cut(body))"
    }

    public static func cut(_ text: String) -> String { text.count > maxBody ? "\(text.prefix(maxBody))\n（后面还有，太长略去了）" : text }

    /// 聊天里打了 `/名字 要说的话`；没有这个做法就当普通的话。
    public static func called(in raw: String, from skills: [Skill]) -> Skill? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.first == "/" else { return nil }
        let name = text.dropFirst().prefix { !$0.isWhitespace }
        return skills.first { $0.name == name }
    }

    /// 输入框里正在打 `/`：返回斜杠后面的字
    public static func typing(_ text: String) -> String? { text.wholeMatch(of: #/\/(\S*)/#).map { String($0.1) } }
}
