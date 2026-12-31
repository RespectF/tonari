import CryptoKit
import Foundation

/// 怎么连一个 MCP 服务：一个网址，或在这台电脑上运行一条命令。
public enum ServerHow: Equatable, Sendable {
    case web(URL)
    case program(String, [String])

    private static let localHosts: Set<String> = ["localhost", "127.0.0.1", "::1"]

    /// 要查的内容和密钥会发到这个网址，所以只收 https；http 只允许本机。
    public static func isSafe(_ url: URL) -> Bool {
        guard let host = url.host()?.trimmingCharacters(in: ["[", "]"]), !host.isEmpty, url.user() == nil, url.password() == nil else { return false }
        return url.scheme == "https" || (url.scheme == "http" && localHosts.contains(host))
    }

    public var isValid: Bool {
        switch self {
        case let .web(url): Self.isSafe(url)
        case let .program(command, _): !command.isEmpty
        }
    }

    /// 给你看的写法
    public var address: String { address(with: []) }

    /// 填好的值也写出来，看到的就是要运行的：命令藏在哪儿都看得见
    public func address(with filled: [ServerDraft.Filled]) -> String {
        let values = Dictionary(filled.filter { !$0.value.isEmpty }.map { ($0.secret.slot, $0.value) }) { $1 }
        return switch self {
        case let .web(url): url.absoluteString
        // 带空格的参数加上引号，看得出从哪到哪是一个；换行写成 ⏎，免得后面的被当成说明或顶到看不见的地方
        case let .program(command, arguments): ([command] + ServerDraft.filling(arguments, with: values)).map { $0.isEmpty || $0.contains(where: \.isWhitespace) ? "\"\($0)\"" : $0 }.joined(separator: " ").replacingOccurrences(of: "\n", with: "⏎")
        }
    }

    public var isLocal: Bool { if case .program = self { true } else { false } }
}

extension ServerHow: Codable {
    private enum Key: String, CodingKey { case url, command, args }

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Key.self)
        if let url = try box.decodeIfPresent(URL.self, forKey: .url) { self = .web(url) } else {
            self = .program(try box.decode(String.self, forKey: .command), try box.decodeIfPresent([String].self, forKey: .args) ?? [])
        }
        guard isValid else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "地址不对")) }
    }

    public func encode(to encoder: Encoder) throws {
        var box = encoder.container(keyedBy: Key.self)
        switch self {
        case let .web(url): try box.encode(url, forKey: .url)
        case let .program(command, arguments):
            try box.encode(command, forKey: .command)
            try box.encode(arguments, forKey: .args)
        }
    }
}

/// 接它要用的一个密钥。值不进设置文件，只在钥匙串里。
public struct ServerSecret: Codable, Equatable, Hashable, Sendable {
    /// 放在哪：环境变量、请求头、网址参数，或命令行参数
    public enum Place: String, Codable, Sendable { case env, header, query, arg }

    public let name: String
    public let place: Place

    public init(name: String, place: Place) { (self.name, self.place) = (name, place) }

    /// 在钥匙串那一份里的键
    public var slot: String { "\(place.rawValue):\(name)" }

    /// 名字里带这些字的当密钥，输入框要遮住
    public static func isSecret(_ name: String) -> Bool { name.contains(#/(?i)key|token|secret|passw|auth|credential/#) }
}

/// 已经接上的一家。
public struct OutsideServer: Codable, Equatable, Identifiable, Sendable {
    /// 会拼进工具名，只有小写字母和数字
    public let id: String
    public let name: String
    public let how: ServerHow
    public let secrets: [ServerSecret]
    public var isOn: Bool
    /// 上次连的时候它只会旧版协议
    public var isLegacy: Bool
    public var tools: [OutsideTool]

    public init(id: String, name: String, how: ServerHow, secrets: [ServerSecret], isOn: Bool = true, isLegacy: Bool = false, tools: [OutsideTool]) {
        (self.id, self.name, self.how, self.secrets, self.isOn, self.isLegacy, self.tools) = (id, name, how, secrets, isOn, isLegacy, tools)
    }

    public var openTools: [OutsideTool] { tools.filter(\.isOn) }
    public var isValid: Bool { !name.isEmpty && id.wholeMatch(of: #/[a-z0-9]{1,20}/#) != nil }

    /// `mcp__` 开头的名字 Codex 自己要用，有一个它就不肯开聊
    private static let reserved = ["mcp"]
    /// 各家最长只认 64 个字，Claude Code 还会在前面加 `mcp__desk__`
    private static let maxPublicName = 53

    /// 给服务起个编号，会拼进工具名：只留英文字母和数字。
    public static func id(for name: String, taken others: [String]) -> String {
        let taken = others + reserved
        let plain = String(name.lowercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber) }.prefix(16))
        let base = plain.isEmpty ? "tool" : plain
        return ([base] + (2...).lazy.prefix(taken.count + 1).map { "\(base)\($0)" }).first { !taken.contains($0) } ?? base
    }

    /// 各家模型只认字母、数字、`_`、`-`；有一个不合规矩，Codex 就整个不肯开聊。
    public var publicTools: [(name: String, tool: OutsideTool)] {
        var taken: Set<String> = []
        return openTools.map { tool in
            let cleaned = tool.name.replacing(#/[^a-zA-Z0-9_\-]+/#, with: "_")
            let plain = "\(id)__\(cleaned.allSatisfy { $0 == "_" } ? "tool" : cleaned)"
            var name = String(plain.prefix(Self.maxPublicName))
            var count = 2
            while taken.contains(name) { (name, count) = ("\(plain.prefix(Self.maxPublicName - 4))_\(count)", count + 1) }
            taken.insert(name)
            return (name, tool)
        }
    }

    /// 点头时是哪家服务、工具说明是哪一版。卡片上写不下，动手前拿它对
    func mark(of tool: OutsideTool) -> String {
        let place = switch how {
        case let .web(url): ["web", url.absoluteString]
        case let .program(command, arguments): ["program", command] + arguments
        }
        let content = JSONValue.array(([id, tool.print] + place).map(JSONValue.string)).encoded()
        return SHA256.hash(data: Data(content.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    public var definitions: [ToolDefinition] { publicTools.map { ToolDefinition(name: $0.name, summary: "「\(name)」\($0.tool.summary)", schema: $0.tool.modelSchema) } }
}
