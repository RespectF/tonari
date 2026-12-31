import Foundation

public enum StreamEvent: Equatable, Sendable {
    /// 新的一段话开始；用过工具后会另起一段
    case began
    case delta(String)
    case finished(String)
    case failed(String)
}

/// `claude -p --output-format stream-json` 的收发格式。
public enum ClaudeStream {
    public static func parse(_ line: Data) -> StreamEvent? {
        guard let root = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { return nil }
        switch root["type"] as? String {
        case "stream_event":
            guard let event = root["event"] as? [String: Any] else { return nil }
            if event["type"] as? String == "message_start" { return .began }
            guard let delta = event["delta"] as? [String: Any],
                  delta["type"] as? String == "text_delta",
                  let text = delta["text"] as? String else { return nil }
            return .delta(text)
        case "result":
            let text = root["result"] as? String ?? ""
            let isError = root["is_error"] as? Bool ?? false
            if isError || text.isEmpty { return .failed(text.isEmpty ? L("没有收到回复") : text) }
            return .finished(text)
        default:
            return nil
        }
    }

    public static func encodeUserMessage(_ text: String, jpeg: Data? = nil) throws -> Data {
        let image: [[String: Any]] = jpeg.map {
            [["type": "image", "source": ["type": "base64", "media_type": "image/jpeg", "data": $0.base64EncodedString()]]]
        } ?? []
        let payload: [String: Any] = [
            "type": "user",
            "message": ["role": "user", "content": image + [["type": "text", "text": text]]],
        ]
        return try JSONSerialization.data(withJSONObject: payload) + Data([0x0A])
    }

    /// 不加载用户配置，内置工具（命令行、读写文件等）全部关掉。
    /// `toolCommand` 是桌宠自己的工具通道；不给就只会聊天。
    public static func arguments(model: String, systemPrompt: String, toolCommand: [String]? = nil) throws -> [String] {
        // 用户设置里登记的插件可能放在“下载”“桌面”里，读到就会弹窗问权限，还算在桌宠头上
        let common = ["--setting-sources", "", "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands",
                      "--tools", "", "--model", model, "--system-prompt", systemPrompt,
                      "--input-format", "stream-json", "--output-format", "stream-json",
                      "--include-partial-messages", "--verbose"]
        guard let toolCommand, let program = toolCommand.first else { return ["-p", "--safe-mode"] + common }
        // --safe-mode 会连桌宠自己的工具一起屏蔽，给工具时不用它
        let servers = ["mcpServers": ["desk": ["command": program, "args": Array(toolCommand.dropFirst())] as [String: Any]]]
        let json = String(decoding: try JSONSerialization.data(withJSONObject: servers), as: UTF8.self)
        return ["-p", "--mcp-config", json, "--allowedTools", "mcp__desk"] + common
    }
}

/// 把管道里零碎的数据拼成整行；汉字可能被切在两块数据中间，所以按字节攒。
public struct LineSplitter: Sendable {
    private let pending: Data
    /// 还没凑成一行的有多少字节
    public var waiting: Int { pending.count }

    public init() { pending = Data() }
    private init(pending: Data) { self.pending = pending }

    public func feeding(_ chunk: Data) -> (splitter: LineSplitter, lines: [Data]) {
        let parts = (pending + chunk).split(separator: 0x0A, omittingEmptySubsequences: false)
        let lines = parts.dropLast().filter { !$0.isEmpty }.map { Data($0) }
        return (LineSplitter(pending: Data(parts.last ?? Data())), lines)
    }
}
