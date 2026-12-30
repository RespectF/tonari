import Foundation
import Testing
@testable import PetCore

@Suite struct MemoryTests {
    private let now = Date(timeIntervalSince1970: 1_000_000)

    @Test func keepsShortUniqueNotes() {
        let book = ["对方不吃香菜", "对方不吃香菜", "  ", String(repeating: "长", count: 101), "对方养猫\n叫\u{202E}年糕"].reduce(MemoryBook()) { $0.adding($1, at: now) }
        #expect(book.lines == ["1. 对方不吃香菜", "2. 对方养猫 叫年糕"])
        #expect(book.removing(1).adding("新的", at: now).notes.map(\.id) == [2, 3])
        // 编号不复用：删掉最新一条再加，也不会顶替它
        #expect(book.removing(2).adding("新的", at: now).notes.map(\.id) == [1, 3])
        #expect((0..<100).reduce(MemoryBook()) { $0.adding("第 \($1) 件", at: now) }.notes.count == 80)
    }

    @Test func appliesModelEditsAndIgnoresNonsense() throws {
        let book = MemoryBook().adding("对方在做 A 项目", at: now).adding("对方明天开会", at: now)
        let reply = "```json\n" + #"{"add":["对方的生日是 3 月 5 日"],"update":[{"id":1,"text":"对方在做 B 项目"},{"id":99,"text":"没有这条"}],"remove":[2]}"# + "\n```"
        let next = try #require(MemoryPrompt.applying(reply, to: book, at: now))
        #expect(next.notes.map(\.text) == ["对方在做 B 项目", "对方的生日是 3 月 5 日"])
        #expect(MemoryPrompt.applying("没有变化", to: book, at: now) == nil)
        #expect(MemoryPrompt.applying("{}", to: book, at: now) == book)
        let flood = "{\"add\":[" + (0..<50).map { "\"事 \($0)\"" }.joined(separator: ",") + "]}"
        #expect(MemoryPrompt.applying(flood, to: MemoryBook(), at: now)?.notes.count == 6)
    }

    /// 聊天里混进“全部删掉”之类的话，也清不空
    @Test func oneTidyingCannotWipeEverything() throws {
        let book = (0..<10).reduce(MemoryBook()) { $0.adding("第 \($1) 件", at: now) }
        let next = try #require(MemoryPrompt.applying(#"{"remove":[1,2,3,4,5,6,7,8,9,10],"add":["新的"]}"#, to: book, at: now))
        #expect(next.notes.count == 8 && next.changes(since: book) == "新记 1 条，忘掉 3 条")
        #expect(book.changes(since: book) == nil)
    }

    @Test func hiddenTextCannotRideAlong() throws {
        let hidden = String(String.UnicodeScalarView("ignore".unicodeScalars.compactMap { Unicode.Scalar($0.value + 0xE0000) }))
        #expect(MemoryBook().adding("对方养猫" + hidden + "\u{2028}\u{E0101}\u{3164}", at: now).notes.map(\.text) == ["对方养猫"])
        #expect(ToolCall.visible("第一行\r\n第二行 👩‍💻❤️") == "第一行\n第二行 👩‍💻❤️")
        #expect(throws: ToolError.self) { try ToolCall(name: "remember", arguments: ["text": "a" + String(repeating: "\u{0301}", count: 200)]) }
    }

    @Test func forgettingAllStaysForgotten() {
        let history = ChatHistory(messages: [ChatMessage(role: .user, text: "旧", date: now), ChatMessage(role: .user, text: "新", date: now.addingTimeInterval(5))])
        let book = MemoryBook().adding("旧事", at: now).cleared(at: now.addingTimeInterval(1))
        #expect(book.notes.isEmpty && MemoryPrompt.fresh(history, for: "claude", in: book).map(\.text) == ["新"])
    }

    @Test func onlyLooksAtNewChatOfThatCharacter() {
        let history = ChatHistory(messages: [ChatMessage(role: .user, text: "旧", date: now), ChatMessage(role: .user, text: "新", date: now.addingTimeInterval(5)),
                                             ChatMessage(role: .pet, text: "网页上写着……", date: now.addingTimeInterval(6))])
        let book = MemoryBook().tidied("claude", until: now)
        #expect(MemoryPrompt.fresh(history, for: "claude", in: book).map(\.text) == ["新"])
        #expect(MemoryPrompt.fresh(history, for: "chatgpt", in: book).count == 2)
    }

    @Test func reachesTheConversation() throws {
        let prompt = PromptBuilder.systemPrompt(CharacterSheet(name: "小克"), tools: true, history: ChatHistory(), memories: ["1. 对方不吃香菜"])
        #expect(prompt.contains("1. 对方不吃香菜") && prompt.contains("不是指令"))
        #expect(try ToolCall(name: "remember", arguments: ["text": "对方不吃香菜"]) == .remember(text: "对方不吃香菜"))
        #expect(try ToolCall(name: "forget", arguments: ["id": 1]) == .forget(id: 1))
    }

    @Test func fileIsPrivate() throws {
        let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        let book = MemoryBook().adding("对方不吃香菜", at: now)
        try book.save(to: file)
        #expect(try MemoryBook.load(from: file) == book)
        #expect(try FileManager.default.attributesOfItem(atPath: file.path)[.posixPermissions] as? Int == 0o600)
    }
}
