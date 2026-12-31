import Foundation
import Testing
@testable import PetCore

@Suite struct APIChatTests {
    @Test func acceptsOnlySafeAddresses() throws {
        #expect(try APIChat.base(" https://api.deepseek.com/v1/chat/completions ").absoluteString == "https://api.deepseek.com/v1")
        #expect(try APIChat.base("http://localhost:11434/v1/").absoluteString == "http://localhost:11434/v1")
        for bad in ["", "api.deepseek.com", "http://api.deepseek.com/v1", "http://localhost.evil.com/v1", "https://u:p@a.com/v1", "https://a.com/v1?key=1", "file:///etc"] {
            #expect(throws: APIChat.Failure.self, "\(bad)") { try APIChat.base(bad) }
        }
    }

    @Test func keyBelongsToOneOrigin() throws {
        let brain = { (address: String, model: String) in BrainConfig(kind: .api, model: model, baseURL: address) }
        #expect(APIChat.isFilled(brain("https://api.deepseek.com/v1", "m"), hasKey: true) && !APIChat.isFilled(brain("https://api.deepseek.com/v1", "m"), hasKey: false))
        #expect(APIChat.isFilled(brain("http://localhost:11434/v1", "qwen"), hasKey: false) && !APIChat.isFilled(brain("http://localhost:11434/v1", " "), hasKey: true) && !APIChat.isFilled(brain("", "m"), hasKey: true))
        let origin = { (text: String) in APIChat.origin(of: try APIChat.base(text)) }
        #expect(try origin("https://API.a.com/v1") == "https://api.a.com" && origin("http://localhost:11434/v1") == "http://localhost:11434")
        #expect(try origin("https://api.a.com/v1") != origin("https://api.b.com/v1"))
    }

    @Test func readsTextAndToolRequestsInPieces() {
        let lines = [
            #"data: {"choices":[{"delta":{"role":"assistant","content":"好"}}]}"#, ": keep-alive", "",
            #"data: {"choices":[{"delta":{"reasoning_content":"想想"}}]}"#,
            #"data: {"choices":[{"delta":{"content":"的"}}]}"#,
            #"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"set_timer","arguments":"{\"min"}}]}}]}"#,
            #"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"utes\":5}"}}]}}]}"#,
            #"data: {"choices":[{"delta":{"tool_calls":[{"index":999,"function":{"name":"x"}}]}}]}"#, "data: [DONE]",
        ]
        let (reply, deltas) = lines.reduce((APIReply(), [String]())) { state, line in
            let step = state.0.reading(line)
            return (step.reply, state.1 + (step.delta.map { [$0] } ?? []))
        }
        #expect(reply.text == "好的" && deltas == ["好", "的"])
        #expect(reply.toolRequests.count == 1 && reply.toolRequests[0].name == "set_timer" && reply.toolRequests[0].values["minutes"] as? Int == 5)
        #expect((reply.message["tool_calls"] as? [[String: Any]])?.first?["id"] as? String == "c1")
    }

    @Test func explainsFailures() throws {
        #expect(APIReply().reading(#"data: {"error":{"message":"overloaded"}}"#).reply.failure == "overloaded")
        #expect(APIChat.reason(status: 401, body: Data(#"{"error":{"message":"bad key"}}"#.utf8)) == "密钥不对或没有权限（401）：bad key")
        #expect(APIChat.hiding("sk-12345678", in: "Incorrect API key: sk-12345678.") == "Incorrect API key: [密钥].")
        #expect(APIChat.hiding(nil, in: "x") == "x" && APIChat.hiding("", in: "x") == "x")
        #expect(APIChat.reason(status: 502, body: Data("<html>".utf8)) == "对方服务出错了（502）")
        #expect(try APIChat.models(from: Data(#"{"data":[{"id":"b"},{"id":"a"}]}"#.utf8)) == ["a", "b"])
        #expect(try APIChat.models(from: Data("{}".utf8)) == [])
        #expect(throws: APIChat.Failure.self) { try APIChat.models(from: Data("<!doctype html>".utf8)) }
    }

    @Test func bodyCarriesToolsAndPicture() throws {
        let message = APIChat.userMessage("看看", jpeg: Data([1, 2]))
        let root = try #require(try JSONSerialization.jsonObject(with: APIChat.body(model: "m", messages: [message], tools: ToolCatalog.definitions)) as? [String: Any])
        #expect((root["tools"] as? [[String: Any]])?.count == ToolCatalog.names.count && root["stream"] as? Bool == true)
        #expect(String(decoding: try APIChat.body(model: "m", messages: [message]), as: UTF8.self).contains("base64,AQI="))
    }
}

@Suite struct CodexSessionTests {
    private func object(_ data: Data) -> [String: Any] { (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:] }

    private func read(_ session: inout CodexSession, _ json: String) -> ChatStep { session.reading(Data(json.utf8)) }

    private static let safeThread = #"{"id":3,"result":{"thread":{"id":"t1","environments":[]},"approvalPolicy":"never","sandbox":{"type":"readOnly","networkAccess":false}}}"#
    private static let noTools = #"{"id":4,"result":{"data":[{"name":"computer-use","tools":{}},{"name":"mono","tools":{}}],"nextCursor":null}}"#

    /// 走到核实那一步
    private func started(model: String = "") -> (CodexSession, ChatStep) {
        var session = CodexSession(model: model, systemPrompt: "人设", directory: "/empty", tools: ToolCatalog.definitions)
        #expect(session.opening().count == 5 && session.asking("你好").isEmpty)
        #expect(read(&session, #"{"id":1,"result":{"config":{"mcp_servers":{"mono":{},"computer-use":{}}}}}"#) == ChatStep())
        let start = read(&session, #"{"id":2,"result":{"data":[{"id":"big"},{"id":"luna","isDefault":true}]}}"#)
        return (session, start)
    }

    @Test func turnsOffEverythingElseBeforeStarting() throws {
        let first = try #require(started().1.replies.first)
        let params = try #require(object(first)["params"] as? [String: Any])
        let config = try #require(params["config"] as? [String: Any])
        #expect(params["model"] as? String == "luna" && params["sandbox"] as? String == "read-only" && params["approvalPolicy"] as? String == "never")
        #expect((params["environments"] as? [Any])?.isEmpty == true && params["ephemeral"] as? Bool == true && params["baseInstructions"] as? String == "人设")
        #expect(Set((config["mcp_servers"] as? [String: [String: Bool]] ?? [:]).filter { $0.value["enabled"] == false }.keys) == ["mono", "computer-use"])
        #expect((config["features"] as? [String: Bool])?["shell_tool"] == false)
        #expect((params["dynamicTools"] as? [[String: Any]])?.count == ToolCatalog.names.count)
        let chosen = try #require(started(model: "mine").1.replies.first)
        #expect(object(chosen).description.contains("mine"))
    }

    @Test func sendsNothingUntilVerified() throws {
        var (session, _) = started()
        #expect(read(&session, Self.safeThread).replies.count == 1)
        let ready = read(&session, Self.noTools)
        let sent = try #require(ready.replies.first)
        let turn = object(sent)
        #expect(turn["method"] as? String == "turn/start" && turn.description.contains("t1"))
        #expect(session.asking("第二句").count == 1)
    }

    @Test(arguments: [
        #"{"id":3,"result":{"thread":{"id":"t1","environments":[{"id":"local"}]},"approvalPolicy":"never","sandbox":{"type":"readOnly"}}}"#,
        #"{"id":3,"result":{"thread":{"id":"t1"},"approvalPolicy":"never","sandbox":{"type":"readOnly"}}}"#,
        #"{"id":3,"result":{"thread":{"id":"t1","environments":[]},"approvalPolicy":"on-request","sandbox":{"type":"readOnly"}}}"#,
        #"{"id":3,"result":{"thread":{"id":"t1","environments":[]},"approvalPolicy":"never","sandbox":{"type":"workspaceWrite"}}}"#,
    ])
    func refusesThreadsThatCanTouchTheMac(reply: String) {
        var (session, _) = started()
        let step = read(&session, reply)
        #expect(step.mustStop && step.replies.isEmpty)
    }

    @Test func refusesWhenOtherToolsRemainOrComeBack() {
        var (session, _) = started()
        _ = read(&session, Self.safeThread)
        var other = session, vague = session
        // 没说清有没有工具，也当有
        #expect(read(&vague, #"{"id":4,"result":{"data":[{"name":"computer-use"}]}}"#).mustStop)
        #expect(read(&session, #"{"id":4,"result":{"data":[{"name":"computer-use","tools":{"click":{}}}]}}"#).mustStop)
        #expect(read(&other, Self.noTools).replies.count == 1)
        #expect(read(&other, #"{"method":"mcpServer/startupStatus/updated","params":{"name":"x","status":"starting"}}"#).mustStop)
        for kind in ["commandExecution", "collabAgentToolCall", "以后新出的"] {
            #expect(read(&other, #"{"method":"item/started","params":{"item":{"type":"\#(kind)"}}}"#).mustStop)
        }
        #expect(!read(&other, #"{"method":"item/started","params":{"item":{"type":"reasoning"}}}"#).mustStop)
    }

    @Test func streamsReplyAndRunsOnlyOurTools() throws {
        var (session, _) = started()
        _ = read(&session, Self.safeThread)
        _ = read(&session, Self.noTools)
        let call = try #require(read(&session, #"{"method":"item/tool/call","id":7,"params":{"tool":"set_timer","arguments":{"minutes":2}}}"#).toolCall)
        #expect(call.name == "set_timer" && call.values["minutes"] as? Int == 2)
        #expect(object(CodexSession.toolReply(to: call, text: "好", isError: false))["id"] as? Int == 7)
        let refusal = try #require(read(&session, #"{"method":"item/commandExecution/requestApproval","id":8,"params":{}}"#).replies.first)
        #expect(object(refusal)["error"] != nil)
        #expect(read(&session, #"{"method":"item/started","params":{"item":{"type":"agentMessage"}}}"#).events == [.began])
        #expect(read(&session, #"{"method":"item/agentMessage/delta","params":{"delta":"好"}}"#).events == [.delta("好")])
        _ = read(&session, #"{"method":"item/completed","params":{"item":{"type":"agentMessage","text":"好的"}}}"#)
        #expect(read(&session, #"{"method":"turn/completed","params":{"turn":{"status":"completed"}}}"#).events == [.finished("好的")])
    }

    @Test func saysWhenNotSignedIn() {
        let (session, _) = started()
        func reply(_ json: String) -> ChatStep { var copy = session; return read(&copy, json) }
        let refused = reply(#"{"id":5,"result":{"account":null,"requiresOpenaiAuth":true}}"#)
        #expect(refused.mustStop && refused.events == [.failed("Codex 还没登录。打开 ChatGPT 桌面版，或在终端运行一次 codex，登录好再试")])
        // 用自己的服务商、已经登录、旧版没有这个，都照常
        for fine in [#"{"id":5,"result":{"account":null,"requiresOpenaiAuth":false}}"#, #"{"id":5,"result":{"account":{"type":"chatgpt"},"requiresOpenaiAuth":true}}"#, #"{"id":5,"error":{"message":"unknown method"}}"#] {
            #expect(reply(fine) == ChatStep())
        }
    }

    @Test func passesOnFailures() {
        var (session, _) = started()
        #expect(read(&session, #"{"id":3,"error":{"message":"no login"}}"#).events == [.failed("Codex 没接上：no login")])
        #expect(read(&session, #"{"method":"turn/completed","params":{"turn":{"status":"failed","error":{"message":"limit"}}}}"#).events == [.failed("Codex：limit")])
    }
}
