import Foundation

/// OpenAI 兼容的聊天接口（DeepSeek、Kimi、通义、OpenRouter、Ollama 等都支持）：地址校验、请求体和流式回复的解析。
public enum APIChat {
    public struct Failure: LocalizedError, Equatable {
        public let message: String
        public init(_ message: String) { self.message = message }
        public var errorDescription: String? { message }
    }

    /// 常见服务商，填地址时一键带出。
    public static var providers: [(name: String, baseURL: String)] { [
        ("DeepSeek", "https://api.deepseek.com/v1"),
        ("OpenAI", "https://api.openai.com/v1"),
        ("Kimi", "https://api.moonshot.cn/v1"),
        (L("通义千问"), "https://dashscope.aliyuncs.com/compatible-mode/v1"),
        ("OpenRouter", "https://openrouter.ai/api/v1"),
        (L("本机 Ollama"), "http://localhost:11434/v1"),
    ] }

    private static let localHosts: Set<String> = ["localhost", "127.0.0.1", "::1"]

    /// 密钥会发往这个地址，所以只收 https；http 只允许本机。
    public static func base(_ text: String) throws -> URL {
        var trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        for ending in ["/chat/completions", "/"] where trimmed.hasSuffix(ending) { trimmed.removeLast(ending.count) }
        guard let parts = URLComponents(string: trimmed), let host = parts.host, !host.isEmpty, let url = parts.url else { throw Failure(L("接口地址不对，应该像 https://api.deepseek.com/v1")) }
        guard parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil else { throw Failure(L("接口地址里不要带账号、密钥或参数")) }
        guard parts.scheme == "https" || (parts.scheme == "http" && isLocal(url)) else { throw Failure(L("接口地址要用 https 开头，只有本机的服务可以用 http")) }
        return url
    }

    public static func isLocal(_ url: URL) -> Bool { url.host().map { localHosts.contains($0.trimmingCharacters(in: ["[", "]"])) } ?? false }

    /// 要填的都填了没有：地址、模型名、密钥；本机的服务可以没有密钥
    public static func isFilled(_ brain: BrainConfig, hasKey: Bool) -> Bool {
        guard let base = try? base(brain.baseURL), !brain.model.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        return hasKey || isLocal(base)
    }

    /// 密钥按“协议 + 域名 + 端口”存，换了地址就取不到旧密钥，不会发错地方。
    public static func origin(of url: URL) -> String {
        "\(url.scheme ?? "")://\(url.host()?.lowercased() ?? "")" + (url.port.map { ":\($0)" } ?? "")
    }

    /// 用量里写的是哪家：`api.deepseek.com`、`localhost:11434`
    public static func host(of url: URL) -> String {
        let name = (url.host() ?? "").lowercased()
        let isDefault = url.port == nil || (url.scheme?.lowercased() == "https" && url.port == 443) || (url.scheme?.lowercased() == "http" && url.port == 80)
        return (name.contains(":") && !name.hasPrefix("[") ? "[\(name)]" : name) + (isDefault ? "" : ":\(url.port ?? 0)")
    }

    /// `asksUsage` 请它最后报一下用了多少 token
    public static func body(model: String, messages: [[String: Any]], tools: [ToolDefinition] = [], asksUsage: Bool = true) throws -> Data {
        var root: [String: Any] = ["model": model, "messages": messages, "stream": true]
        if asksUsage { root["stream_options"] = ["include_usage": true] }
        if !tools.isEmpty { root["tools"] = tools.map(\.function) }
        return try JSONSerialization.data(withJSONObject: root)
    }

    public static func userMessage(_ text: String, jpeg: Data?) -> [String: Any] {
        guard let jpeg else { return ["role": "user", "content": text] }
        let image: [String: Any] = ["type": "image_url", "image_url": ["url": "data:image/jpeg;base64,\(jpeg.base64EncodedString())"]]
        return ["role": "user", "content": [image, ["type": "text", "text": text]]]
    }

    /// 不是接口坏了，是它不收我们带的工具
    public static func isAboutTools(status: Int, body: Data) -> Bool { [400, 404, 422].contains(status) && String(decoding: body, as: UTF8.self).contains(#/(?i)tool|function.?call/#) }

    /// 不认的是「顺便报用量」这一项。它报错时可能把整个请求抄回来，里面也有工具，所以先看这个
    public static func isAboutUsage(status: Int, body: Data) -> Bool { [400, 422].contains(status) && String(decoding: body, as: UTF8.self).contains("stream_options") }

    /// 出错时对方返回的说明，截短了给用户看。
    public static func reason(status: Int, body: Data) -> String {
        let root = try? JSONSerialization.jsonObject(with: body) as? [String: Any]
        let detail = (root?["error"] as? [String: Any])?["message"] as? String ?? root?["message"] as? String ?? root?["error"] as? String ?? ""
        let hint = switch status {
        case 401, 403: L("密钥不对或没有权限")
        case 402: L("账户余额不足")
        case 404: L("地址或模型名不对")
        case 429: L("请求太频繁，或额度用完了")
        case 500...: L("对方服务出错了")
        default: L("对方没接受这次请求")
        }
        return detail.isEmpty ? L("{hint}（{status}）", ["hint": hint, "status": "\(status)"]) : L("{hint}（{status}）：{detail}", ["hint": hint, "status": "\(status)", "detail": String(detail.prefix(200))])
    }

    /// 有的服务会把密钥原样写进报错里，显示和记日志前先遮住。
    public static func hiding(_ key: String?, in text: String) -> String {
        guard let key, key.count >= 8 else { return text }
        return text.replacingOccurrences(of: key, with: L("[密钥]"))
    }

    /// 地址填成了网页时给的不是 JSON，直接说地址不对
    public static func models(from body: Data) throws(Failure) -> [String] {
        guard let root = try? JSONSerialization.jsonObject(with: body) else { throw Failure(L("这个地址返回的不是模型接口的内容，检查一下接口地址")) }
        return (((root as? [String: Any])?["data"] as? [[String: Any]]) ?? []).compactMap { $0["id"] as? String }.sorted()
    }
}

/// 一次回复的流式数据，逐行喂进来攒成完整内容。
public struct APIReply: Equatable, Sendable {
    public struct ToolRequest: Equatable, Sendable {
        public var id = ""
        public var name = ""
        public var arguments = ""

        /// 模型偶尔会给空串或坏 JSON，按没有参数处理，由后面的校验报错。
        public var values: [String: Any] {
            (try? JSONSerialization.jsonObject(with: Data(arguments.utf8)) as? [String: Any]) ?? [:]
        }
    }

    /// 这次请求用了多少 token，接口说的
    public struct Usage: Equatable, Sendable {
        public let input: Int
        public let output: Int
        public let cached: Int

        public init(input: Int, output: Int, cached: Int) { (self.input, self.output, self.cached) = (input, output, cached) }

        /// 命中缓存的那部分各家写在不同地方
        init?(_ json: [String: Any]?) {
            guard let json, let input = json["prompt_tokens"] as? Int, let output = json["completion_tokens"] as? Int, input >= 0, output >= 0 else { return nil }
            let cached = (json["prompt_tokens_details"] as? [String: Any])?["cached_tokens"] as? Int ?? json["prompt_cache_hit_tokens"] as? Int ?? json["cached_tokens"] as? Int ?? 0
            self.init(input: input, output: output, cached: max(0, cached))
        }
    }

    static let maxToolRequests = 8

    public private(set) var text = ""
    public private(set) var toolRequests: [ToolRequest] = []
    public private(set) var failure: String?
    /// 每一段都报的，报的是到这一刻的总数，留最后一次
    public private(set) var usage: Usage?

    public init() {}

    /// 返回新的累计结果，以及这一行带来的新文字。
    public func reading(_ line: String) -> (reply: APIReply, delta: String?) {
        guard line.hasPrefix("data:"),
              let root = try? JSONSerialization.jsonObject(with: Data(line.dropFirst(5).utf8)) as? [String: Any] else { return (self, nil) }
        var next = self
        if let error = root["error"] {
            next.failure = (error as? [String: Any])?["message"] as? String ?? "\(error)"
            return (next, nil)
        }
        let choice = (root["choices"] as? [[String: Any]])?.first
        // Kimi 把整份放在 choices 里
        if let usage = Usage(root["usage"] as? [String: Any] ?? choice?["usage"] as? [String: Any]) { next.usage = usage }
        guard let delta = choice?["delta"] as? [String: Any] else { return (next, nil) }
        for part in delta["tool_calls"] as? [[String: Any]] ?? [] { next.add(part) }
        let piece = delta["content"] as? String ?? ""
        next.text += piece
        return (next, piece.isEmpty ? nil : piece)
    }

    private mutating func add(_ part: [String: Any]) {
        let index = part["index"] as? Int ?? max(0, toolRequests.count - 1)
        guard (0..<Self.maxToolRequests).contains(index) else { return }
        while toolRequests.count <= index { toolRequests.append(ToolRequest()) }
        let function = part["function"] as? [String: Any] ?? [:]
        if let id = part["id"] as? String, !id.isEmpty { toolRequests[index].id = id }
        if let name = function["name"] as? String { toolRequests[index].name += name }
        if let arguments = function["arguments"] as? String { toolRequests[index].arguments += arguments }
    }

    /// 带工具请求的这一轮要原样放回对话里，对方才认得后面的结果。
    public var message: [String: Any] {
        guard !toolRequests.isEmpty else { return ["role": "assistant", "content": text] }
        return ["role": "assistant", "content": text, "tool_calls": toolRequests.map { request in
            ["id": request.id, "type": "function", "function": ["name": request.name, "arguments": request.arguments.isEmpty ? "{}" : request.arguments]] as [String: Any]
        }]
    }

    public static func toolResult(_ text: String, for request: ToolRequest) -> [String: Any] {
        ["role": "tool", "tool_call_id": request.id, "content": text]
    }
}
