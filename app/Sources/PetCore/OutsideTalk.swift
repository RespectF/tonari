import Foundation

/// 和外接的 MCP 服务说话时的一条条消息（JSON-RPC）。新旧两代协议的写法都在这里，收发由 `MCPLink` 管。
///
/// 2026-07-28 这一代没有握手，每次请求都带着版本；再早的要先 `initialize`。
public enum OutsideTalk {
    public static let modern = "2026-07-28"
    static let legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]
    private static let client: JSONValue = .object(["name": .string("linzhuo"), "version": .string("1")])

    /// 一个要对方回答的请求
    public struct Request: Equatable, Sendable {
        public let id: Int
        public let method: String
        public let body: JSONValue
        /// 走网址时，新版要求把方法、工具名和部分参数也写进请求头
        public let headers: [String: String]
    }

    public struct Refusal: Error, Equatable, Sendable {
        public let code: Int
        public let message: String
    }

    public enum Incoming: Equatable, Sendable {
        case answer(id: Int, JSONValue)
        case refusal(id: Int, Refusal)
        /// 对方反过来要我们做事。只回 `ping`，别的都不做
        case asking(id: JSONValue, method: String)
        /// 还在办，再等等
        case progress(id: Int)
        case notice
    }

    // MARK: 写

    public static func request(_ method: String, id: Int, params: [String: JSONValue] = [:], isModern: Bool, schema: JSONValue? = nil) -> Request {
        // 办事可能要很久，请它隔一会儿报一声
        var meta: [String: JSONValue] = method == "tools/call" ? ["progressToken": .integer(id)] : [:]
        if isModern { meta.merge(["io.modelcontextprotocol/protocolVersion": .string(modern), "io.modelcontextprotocol/clientInfo": client, "io.modelcontextprotocol/clientCapabilities": .object([:])]) { $1 } }
        let body = JSONValue.object(["jsonrpc": .string("2.0"), "id": .integer(id), "method": .string(method), "params": .object(params.merging(meta.isEmpty ? [:] : ["_meta": .object(meta)]) { $1 })])
        return Request(id: id, method: method, body: body, headers: isModern ? headers(method, params, schema: schema) : [:])
    }

    public static func hello(id: Int) -> Request {
        request("initialize", id: id, params: ["protocolVersion": .string(legacyVersions[0]), "capabilities": .object([:]), "clientInfo": client], isModern: false)
    }

    public static func note(_ method: String, params: [String: JSONValue] = [:]) -> JSONValue {
        .object(["jsonrpc": .string("2.0"), "method": .string(method)].merging(params.isEmpty ? [:] : ["params": .object(params)]) { $1 })
    }

    public static func reply(to id: JSONValue, method: String) -> JSONValue {
        let content: [String: JSONValue] = method == "ping" ? ["result": .object([:])] : ["error": .object(["code": .integer(-32601), "message": .string("Method not found")])]
        return .object(["jsonrpc": .string("2.0"), "id": id].merging(content) { $1 })
    }

    // MARK: 请求头

    private static func headers(_ method: String, _ params: [String: JSONValue], schema: JSONValue?) -> [String: String] {
        var headers = ["MCP-Protocol-Version": modern, "Mcp-Method": method]
        if method == "tools/call", let name = params["name"]?.text { headers["Mcp-Name"] = headerValue(name) }
        guard let schema, let arguments = params["arguments"] else { return headers }
        return headers.merging(mirrored(schema, arguments)) { $1 }
    }

    /// 工具可以指明把哪个参数也抄一份到请求头（`x-mcp-header`），不抄会被拒收。
    private static func mirrored(_ schema: JSONValue, _ values: JSONValue) -> [String: String] {
        (schema["properties"]?.fields ?? [:]).reduce(into: [:]) { headers, property in
            guard let value = values[property.key] else { return }
            if let name = property.value["x-mcp-header"]?.text, name.wholeMatch(of: #/[!#$%&'*+\-.^_`|~0-9A-Za-z]+/#) != nil, let plain = plain(value) { headers["Mcp-Param-\(name)"] = headerValue(plain) }
            headers.merge(mirrored(property.value, value)) { $1 }
        }
    }

    private static func plain(_ value: JSONValue) -> String? {
        switch value {
        case let .string(text): text
        case let .bool(flag): flag ? "true" : "false"
        case let .integer(whole): String(whole)
        default: nil
        }
    }

    /// 请求头里只能放普通的英文字符，别的包成 base64。
    static func headerValue(_ text: String) -> String {
        let isPlain = !text.isEmpty && text == text.trimmingCharacters(in: .whitespaces) && !(text.hasPrefix("=?base64?") && text.hasSuffix("?="))
            && text.unicodeScalars.allSatisfy { $0 == "\t" || (0x20...0x7E).contains($0.value) }
        return isPlain ? text : "=?base64?\(Data(text.utf8).base64EncodedString())?="
    }

    // MARK: 读

    public static func read(_ data: Data) -> Incoming? {
        guard let root = try? JSONValue(parsing: data), root.fields != nil else { return nil }
        if let method = root["method"]?.text {
            if let id = root["id"] { return .asking(id: id, method: method) }
            return (method == "notifications/progress" ? root["params"]?["progressToken"]?.whole : nil).map { .progress(id: $0) } ?? .notice
        }
        guard let id = root["id"]?.whole else { return nil }
        if let result = root["result"] { return .answer(id: id, result) }
        guard let error = root["error"] else { return nil }
        return .refusal(id: id, Refusal(code: error["code"]?.whole ?? 0, message: error["message"]?.text ?? ""))
    }

    /// 问过 `server/discover`：答应了新版才用新版。
    public static func isModern(_ discovered: JSONValue) -> Bool { discovered["supportedVersions"]?.list?.contains(.string(modern)) == true }

    /// 旧版握手谈好的版本；不认识的返回 nil。
    public static func agreed(_ welcome: JSONValue) -> String? { welcome["protocolVersion"]?.text.flatMap { legacyVersions.contains($0) ? $0 : nil } }
}

/// 网址类的服务可能用事件流回答：一行行喂进来，遇到空行就是凑成了一条。
struct EventLines: Sendable {
    private var pending: [String] = []

    mutating func take(_ line: String) -> OutsideTalk.Incoming? {
        guard line.isEmpty else {
            guard line.hasPrefix("data:") else { return nil }
            let more = line.dropFirst(5)
            pending.append(String(more.first == " " ? more.dropFirst() : more))
            return nil
        }
        defer { pending = [] }
        return pending.isEmpty ? nil : OutsideTalk.read(Data(pending.joined(separator: "\n").utf8))
    }
}

/// 连不上、没办成的原因。
public struct LinkError: Error, Equatable, Sendable {
    /// 没有这个程序；没启动起来；要登录或密钥不对；没有这个服务；太久没回；它回了错误；它还要补充信息；其他
    public enum Trouble: Sendable { case missing, crashed, locked, nothing, slow, refused, asksMore, unreachable }

    public let trouble: Trouble
    public let message: String

    public init(_ trouble: Trouble, _ message: String = "") { (self.trouble, self.message) = (trouble, message) }

    /// 换一种协议版本再试也没用
    public var isSettled: Bool { [.missing, .locked, .nothing].contains(trouble) }

    /// 常见的启动程序是哪个软件带的，没装时好告诉你装什么
    private static let makers = ["npx": "Node.js", "node": "Node.js", "uvx": "uv", "uv": "uv", "docker": "Docker", "python3": "Python", "python": "Python", "bunx": "Bun"]

    /// 报错里带着密钥的话先遮住
    func masked(_ secrets: [String]) -> LinkError { LinkError(trouble, secrets.filter { $0.count >= 6 }.reduce(message) { $0.replacingOccurrences(of: $1, with: "[···]") }) }

    /// 换成看得懂的话。`hasKey` 是填过密钥没有。
    public func explained(for how: ServerHow, hasKey: Bool) -> String {
        switch trouble {
        case .missing:
            guard case let .program(command, _) = how else { return message }
            guard let maker = Self.makers[(command as NSString).lastPathComponent] else { return L("没找到「{program}」这个程序，看看位置对不对", ["program": command]) }
            return L("没找到 {program}，它是 {maker} 带的，先装好 {maker} 再试", ["program": command, "maker": maker])
        case .locked: return hasKey ? L("它不认这个密钥，检查一下") : L("它要登录才能用。网页登录这一版还接不了；有访问令牌的话，加进配置里再试")
        case .nothing: return L("这个网址上没有 MCP 服务，检查一下地址")
        case .slow: return L("等太久没有回音，再试一次")
        case .refused: return L("它回了个错误：{reason}", ["reason": String(message.prefix(240))])
        case .asksMore: return L("它还要你补充信息，这一版还接不了")
        case .crashed:
            // 程序自己说的话往往很长，最后几行才是原因
            let tail = message.trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "\n").suffix(3).joined(separator: "\n")
            return L("没启动起来，它说：{reason}", ["reason": String(tail.suffix(240))])
        case .unreachable: return how.isLocal ? L("连不上：{reason}", ["reason": String(message.prefix(240))]) : L("连不上这个网址，检查一下网络和地址")
        }
    }
}
