import Foundation

/// 聊天进程调用工具时用的协议（MCP，一行一条 JSON-RPC）。
public enum MCPMessage {
    public enum Request {
        case initialize(version: String)
        case listTools
        case call(name: String, arguments: [String: Any])
        case ping
        case unknown(String)
    }

    /// 返回 nil 表示是通知或读不懂，不需要回复。
    public static func parse(_ line: Data) -> (id: Any, request: Request)? {
        guard let root = try? JSONSerialization.jsonObject(with: line) as? [String: Any],
              let id = root["id"], let method = root["method"] as? String else { return nil }
        let params = root["params"] as? [String: Any] ?? [:]
        switch method {
        case "initialize": return (id, .initialize(version: params["protocolVersion"] as? String ?? "2025-06-18"))
        case "tools/list": return (id, .listTools)
        case "tools/call": return (id, .call(name: params["name"] as? String ?? "", arguments: params["arguments"] as? [String: Any] ?? [:]))
        case "ping": return (id, .ping)
        default: return (id, .unknown(method))
        }
    }

    public static func welcome(id: Any, version: String) -> Data {
        encode(id: id, result: ["protocolVersion": version, "capabilities": ["tools": [String: Any]()], "serverInfo": ["name": "desk", "version": "1"]])
    }

    public static func tools(id: Any, _ definitions: [ToolDefinition]) -> Data { encode(id: id, result: ["tools": definitions.map(\.mcp)]) }
    public static func pong(id: Any) -> Data { encode(id: id, result: [:]) }

    public static func outcome(id: Any, text: String, isError: Bool) -> Data {
        encode(id: id, result: ["content": [["type": "text", "text": text]], "isError": isError])
    }

    public static func unsupported(id: Any, method: String) -> Data {
        encode(["jsonrpc": "2.0", "id": id, "error": ["code": -32601, "message": "不支持 \(method)"]])
    }

    private static func encode(id: Any, result: [String: Any]) -> Data { encode(["jsonrpc": "2.0", "id": id, "result": result]) }

    private static func encode(_ message: [String: Any]) -> Data {
        // 内容全由本程序组装，都是合法 JSON 类型
        ((try? JSONSerialization.data(withJSONObject: message)) ?? Data()) + Data([0x0A])
    }
}
