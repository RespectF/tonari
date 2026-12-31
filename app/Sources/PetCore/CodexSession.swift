import Foundation

/// 和 `codex app-server` 对话的状态机（一行一条 JSON-RPC）。
///
/// Codex 本来是编程工具，会带上命令行和用户装的其他工具。这里只要它聊天，所以先关掉这些，
/// 再向它核实确实关干净了；核实不了就不发任何消息。
public struct CodexSession: Sendable {
    public static let arguments = ["app-server"]

    private enum Stage: Equatable, Sendable {
        case connecting, checking(thread: String), ready(thread: String)
    }

    private enum RequestID {
        static let hello = 0, config = 1, models = 2, start = 3, tools = 4, account = 5, firstTurn = 10
    }

    /// 只留代码里调用我们自己工具所需的部分，其余能动电脑、上网、派生代理的都关掉
    private static let disabledFeatures = [
        "apps", "plugins", "computer_use", "browser_use", "browser_use_external", "hooks", "goals", "image_generation",
        "memories", "multi_agent", "multi_agent_v2", "shell_tool", "unified_exec", "remote_control", "js_repl",
    ]
    /// 纯聊天只会出现这些；冒出别的，说明它带着我们不认识的本事
    private static let expectedItems: Set<String> = ["userMessage", "agentMessage", "reasoning", "dynamicToolCall", "contextCompaction"]
    private static var unsafeReason: String { L("这个版本的 Codex 关不掉它自带的工具，为安全起见没有接上。更新 ChatGPT 桌面版或 Codex 后再试，也可以在设置里改用自己的模型 API。") }

    private let model: String
    private let systemPrompt: String
    private let directory: String
    private let tools: [ToolDefinition]
    private var stage = Stage.connecting
    private var servers: [String]?
    private var chosenModel: String?
    private var waiting: Data?
    private var turn = RequestID.firstTurn
    private var lastText = ""

    public init(model: String, systemPrompt: String, directory: String, tools: [ToolDefinition] = []) {
        (self.model, self.systemPrompt, self.directory, self.tools) = (model, systemPrompt, directory, tools)
    }

    public func opening() -> [Data] {
        [
            Self.line(["method": "initialize", "id": RequestID.hello, "params": [
                "clientInfo": ["name": "desk_pet", "title": "Desk Pet", "version": "1.0.0"], "capabilities": ["experimentalApi": true],
            ] as [String: Any]]),
            Self.line(["method": "initialized", "params": [String: Any]()]),
            Self.line(["method": "account/read", "id": RequestID.account, "params": [String: Any]()]),
            Self.line(["method": "config/read", "id": RequestID.config, "params": [String: Any]()]),
            Self.line(["method": "model/list", "id": RequestID.models, "params": [String: Any]()]),
        ]
    }

    /// 还没核实完就先攒着，核实完再发。
    public mutating func asking(_ text: String, jpeg: Data? = nil) -> [Data] {
        let picture: [[String: Any]] = jpeg.map { [["type": "image", "url": "data:image/jpeg;base64,\($0.base64EncodedString())"]] } ?? []
        let input = picture + [["type": "text", "text": text]]
        lastText = ""
        guard case let .ready(thread) = stage else {
            waiting = try? JSONSerialization.data(withJSONObject: input)
            return []
        }
        return [startTurn(input, thread: thread)]
    }

    private mutating func startTurn(_ input: Any, thread: String) -> Data {
        turn += 1
        return Self.line(["method": "turn/start", "id": turn, "params": ["threadId": thread, "input": input]])
    }

    public static func toolReply(to call: RemoteToolCall, text: String, isError: Bool) -> Data {
        line(["id": identifier(call.id), "result": ["success": !isError, "contentItems": [["type": "inputText", "text": text]]] as [String: Any]])
    }

    public mutating func reading(_ data: Data) -> ChatStep {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return ChatStep() }
        guard let method = root["method"] as? String else { return readingReply(root) }
        let params = root["params"] as? [String: Any] ?? [:]
        guard let id = root["id"] else { return readingNotice(method, params) }
        guard method == "item/tool/call" else {
            // 申请执行命令、改文件之类，一律不答应
            return ChatStep(replies: [Self.line(["id": id, "error": ["code": -32601, "message": "not supported"]])])
        }
        let arguments = (try? JSONSerialization.data(withJSONObject: params["arguments"] as? [String: Any] ?? [:])) ?? Data("{}".utf8)
        let wrapped = (try? JSONSerialization.data(withJSONObject: ["id": id])) ?? Data()
        return ChatStep(toolCall: RemoteToolCall(id: wrapped, name: params["tool"] as? String ?? "", arguments: arguments))
    }

    // MARK: 对方的回复

    private mutating func readingReply(_ root: [String: Any]) -> ChatStep {
        guard let id = root["id"] as? Int else { return ChatStep() }
        if id == RequestID.account { return checkAccount(root["result"] as? [String: Any] ?? [:]) }
        if let error = root["error"] as? [String: Any] {
            return .refuse(L("Codex 没接上：{reason}", ["reason": String((error["message"] as? String ?? L("未知原因")).prefix(200))]))
        }
        let result = root["result"] as? [String: Any] ?? [:]
        switch id {
        case RequestID.config:
            servers = ((result["config"] as? [String: Any])?["mcp_servers"] as? [String: Any]).map { Array($0.keys) } ?? []
            return startThreadIfReady()
        case RequestID.models:
            let models = result["data"] as? [[String: Any]] ?? []
            let usual = models.first { $0["isDefault"] as? Bool == true } ?? models.first
            guard let name = model.isEmpty ? usual?["id"] as? String : model else { return .refuse(L("Codex 没有可用的模型，先在终端运行 codex login 看看")) }
            chosenModel = name
            return startThreadIfReady()
        case RequestID.start: return checkThread(result)
        case RequestID.tools: return checkTools(result)
        default: return ChatStep()
        }
    }

    /// 没登录就直接说，不然它会反复重连十几秒才报错。旧版问不出来，照常往下走
    private func checkAccount(_ result: [String: Any]) -> ChatStep {
        guard result["requiresOpenaiAuth"] as? Bool == true, !(result["account"] is [String: Any]) else { return ChatStep() }
        return .refuse(L("Codex 还没登录。打开 ChatGPT 桌面版，或在终端运行一次 codex，登录好再试"))
    }

    private func startThreadIfReady() -> ChatStep {
        guard let servers, let chosenModel else { return ChatStep() }
        let config: [String: Any] = [
            "web_search": "disabled", "project_doc_max_bytes": 0, "model_reasoning_effort": "low",
            "features": Dictionary(uniqueKeysWithValues: Self.disabledFeatures.map { ($0, false) }),
            "mcp_servers": Dictionary(uniqueKeysWithValues: servers.map { ($0, ["enabled": false]) }),
        ]
        return ChatStep(replies: [Self.line(["method": "thread/start", "id": RequestID.start, "params": [
            "model": chosenModel, "cwd": directory, "approvalPolicy": "never", "sandbox": "read-only", "ephemeral": true,
            "environments": [Any](), "isolatedDynamicTools": true, "config": config,
            "baseInstructions": systemPrompt, "developerInstructions": "只用声明给你的工具，不写代码，不提你是编程助手。",
            "dynamicTools": tools.map { $0.mcp.merging(["type": "function"]) { $1 } },
        ] as [String: Any]])])
    }

    /// 只读、不联网、没有执行环境，三样缺一不可。
    private mutating func checkThread(_ result: [String: Any]) -> ChatStep {
        let thread = result["thread"] as? [String: Any] ?? [:]
        let sandbox = result["sandbox"] as? [String: Any] ?? [:]
        guard let id = thread["id"] as? String else { return .refuse(L("Codex 没接上：{reason}", ["reason": L("没有返回会话")])) }
        guard result["approvalPolicy"] as? String == "never", sandbox["type"] as? String == "readOnly", sandbox["networkAccess"] as? Bool != true,
              (thread["environments"] as? [Any])?.isEmpty == true else { return .refuse(Self.unsafeReason) }
        stage = .checking(thread: id)
        return ChatStep(replies: [Self.line(["method": "mcpServerStatus/list", "id": RequestID.tools, "params": ["threadId": id]])])
    }

    /// 用户装的其他工具必须一个都不剩。
    private mutating func checkTools(_ result: [String: Any]) -> ChatStep {
        guard case let .checking(thread) = stage, let list = result["data"] as? [[String: Any]] else { return .refuse(Self.unsafeReason) }
        let isClean = list.allSatisfy { ($0["tools"] as? [String: Any])?.isEmpty ?? ($0["tools"] as? [Any])?.isEmpty ?? false }
        guard isClean, result["nextCursor"] as? String == nil else { return .refuse(Self.unsafeReason) }
        stage = .ready(thread: thread)
        guard let waiting, let input = try? JSONSerialization.jsonObject(with: waiting) else { return ChatStep() }
        self.waiting = nil
        return ChatStep(replies: [startTurn(input, thread: thread)])
    }

    // MARK: 对方的通知

    private mutating func readingNotice(_ method: String, _ params: [String: Any]) -> ChatStep {
        let item = params["item"] as? [String: Any] ?? [:]
        switch method {
        case "mcpServer/startupStatus/updated":
            // 本该全关掉的工具又启动了
            return ["starting", "ready"].contains(params["status"] as? String) ? .refuse(Self.unsafeReason) : ChatStep()
        case "item/started":
            let kind = item["type"] as? String ?? ""
            if !Self.expectedItems.contains(kind) { return .refuse(Self.unsafeReason) }
            return kind == "agentMessage" ? ChatStep(events: [.began]) : ChatStep()
        case "item/agentMessage/delta":
            return (params["delta"] as? String).map { ChatStep(events: [.delta($0)]) } ?? ChatStep()
        case "item/completed":
            if item["type"] as? String == "agentMessage", let text = item["text"] as? String, !text.isEmpty { lastText = text }
            return ChatStep()
        case "turn/completed":
            let turn = params["turn"] as? [String: Any] ?? [:]
            let reason = (turn["error"] as? [String: Any])?["message"] as? String
            guard turn["status"] as? String == "completed", !lastText.isEmpty else { return ChatStep(events: [.failed(reason.map { "Codex：\($0.prefix(200))" } ?? L("没有收到回复"))]) }
            return ChatStep(events: [.finished(lastText)])
        default: return ChatStep()
        }
    }

    // MARK: 编码

    private static func identifier(_ wrapped: Data) -> Any { ((try? JSONSerialization.jsonObject(with: wrapped)) as? [String: Any])?["id"] ?? NSNull() }

    private static func line(_ message: [String: Any]) -> Data { ((try? JSONSerialization.data(withJSONObject: message)) ?? Data()) + Data([0x0A]) }
}
