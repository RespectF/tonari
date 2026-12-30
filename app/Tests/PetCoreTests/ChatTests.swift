import Foundation
import Testing
@testable import PetCore

@Suite struct ChatTests {
    @Test func parsesDeltaResultAndNoise() {
        let delta = #"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"辛苦"}}}"#
        #expect(ClaudeStream.parse(Data(delta.utf8)) == .delta("辛苦"))
        #expect(ClaudeStream.parse(Data(#"{"type":"result","is_error":false,"result":"好"}"#.utf8)) == .finished("好"))
        #expect(ClaudeStream.parse(Data(#"{"type":"result","is_error":true,"result":"limit"}"#.utf8)) == .failed("limit"))
        #expect(ClaudeStream.parse(Data(#"{"type":"result","is_error":false}"#.utf8)) == .failed("没有收到回复"))
        #expect(ClaudeStream.parse(Data(#"{"type":"stream_event","event":{"type":"message_start"}}"#.utf8)) == .began)
        #expect(ClaudeStream.parse(Data(#"{"type":"system"}"#.utf8)) == nil)
        #expect(ClaudeStream.parse(Data("not json".utf8)) == nil)
    }

    @Test func splitterKeepsChineseCutAcrossChunks() {
        let bytes = Data("喵呜\n第二行\n半".utf8)
        var splitter = LineSplitter()
        var lines: [String] = []
        for byte in bytes {
            let step = splitter.feeding(Data([byte]))
            splitter = step.splitter
            lines += step.lines.map { String(decoding: $0, as: UTF8.self) }
        }
        #expect(lines == ["喵呜", "第二行"])
    }

    @Test func userMessageIsOneJSONLine() throws {
        let data = try ClaudeStream.encodeUserMessage("第一行\n\"引号\"")
        #expect(data.filter { $0 == 0x0A }.count == 1 && data.last == 0x0A)
    }

    @Test func screenshotGoesBeforeText() throws {
        let data = try ClaudeStream.encodeUserMessage("这是啥", jpeg: Data([1, 2, 3]))
        let root = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        let content = try #require((root["message"] as? [String: Any])?["content"] as? [[String: Any]])
        #expect(content.map { $0["type"] as? String } == ["image", "text"])
        #expect((content[0]["source"] as? [String: String])?["data"] == "AQID")
    }

    @Test func chatProcessNeverGetsBuiltInTools() throws {
        let plain = try ClaudeStream.arguments(model: "haiku", systemPrompt: "p")
        let handy = try ClaudeStream.arguments(model: "haiku", systemPrompt: "p", toolCommand: ["/a b/DeskPet", "--mcp", "/x"])
        for args in [plain, handy] {
            #expect(args[args.firstIndex(of: "--tools")! + 1] == "" && args.contains("--strict-mcp-config"))
        }
        #expect(plain.contains("--safe-mode") && !plain.contains("--mcp-config"))
        // 不读用户设置：里面登记的插件可能放在“下载”里，一读系统就弹窗问权限
        for arguments in [plain, handy] {
            let flag = try #require(arguments.firstIndex(of: "--setting-sources"))
            #expect(arguments[flag + 1].isEmpty)
        }
        #expect(handy[handy.firstIndex(of: "--allowedTools")! + 1] == "mcp__desk")
        #expect(handy[handy.firstIndex(of: "--setting-sources")! + 1] == "")
    }

    @Test func promptMatchesToolSwitch() {
        let sheet = CharacterSheet(name: "小缇", coder: "Codex")
        let (on, off) = (PromptBuilder.systemPrompt(sheet, tools: true, history: ChatHistory()), PromptBuilder.systemPrompt(sheet, tools: false, history: ChatHistory()))
        #expect(on.contains("你能动手") && on.contains("去找 Codex"))
        #expect(off.contains("你只会聊天") && off.contains("去找 Codex"))
    }

    @Test func replyDropsImitatedClock() {
        #expect(PromptBuilder.cleanReply("[周三 15:57] 嗨") == "嗨")
        #expect(PromptBuilder.cleanReply("[周三 15") == "")
        #expect(PromptBuilder.cleanReply(" 嗨[笑]") == "嗨[笑]")
        #expect(PromptBuilder.cleanReply("好，叫你开会。</br>") == "好，叫你开会。")
        #expect(PromptBuilder.cleanReply("一<br/>二") == "一\n二")
        #expect(PromptBuilder.cleanReply("") == "")
    }

    @Test func historyTrimsAndRoundTrips() throws {
        let long = (0..<250).reduce(ChatHistory()) { $0.appending(ChatMessage(role: .user, text: "\($1)")) }
        #expect(long.messages.count == ChatHistory.maxStored && long.messages.last?.text == "249")
        let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        try long.save(to: file)
        #expect(try ChatHistory.load(from: file) == long)
    }

    @Test func promptsCarryPersonaMemoryAndClock() {
        let sheet = CharacterSheet(name: "阿橙", look: "蓝色短发", persona: "慢性子")
        let history = ChatHistory(messages: [ChatMessage(role: .user, text: "明天要汇报")])
        let system = PromptBuilder.systemPrompt(sheet, tools: true, history: history)
        #expect(system.contains("阿橙") && system.contains("蓝色短发") && system.contains("慢性子") && system.contains("对方：明天要汇报"))

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        let message = PromptBuilder.userMessage("在吗", now: Date(timeIntervalSince1970: 0), work: "Codex 现在没有任务在跑", calendar: calendar)
        #expect(message == "[1970-01-01 周四 08:00，今天是元旦，Codex 现在没有任务在跑]\n在吗")
        let focused = PromptBuilder.userMessage("在吗", now: Date(timeIntervalSince1970: 0), work: "Codex 现在没有任务在跑", focus: "对方正在用「飞书」", calendar: calendar)
        #expect(focused.hasPrefix("[1970-01-01 周四 08:00，今天是元旦，对方正在用「飞书」，Codex"))
    }
}
