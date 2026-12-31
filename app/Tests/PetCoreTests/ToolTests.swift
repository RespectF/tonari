import Foundation
import Testing
@testable import PetCore

@Suite struct ToolTests {
    private let now = Date(timeIntervalSince1970: 1_000_000)

    private func answer(_ data: Data) throws -> [String: Any] {
        try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    @Test func everyListedToolCanBeParsed() throws {
        let sample: [String: Any] = ["name": "x", "path": "/x", "url": "https://a.cn", "text": "t", "title": "t", "content": "c", "minutes": 5, "id": 1, "percent": 30, "about": "演示", "day": "2027-01-08", "hour": 18]
        for name in ToolCatalog.names { _ = try ToolCall(name: name, arguments: sample) }
        #expect(throws: ToolError.self) { try ToolCall(name: "run_command", arguments: ["command": "ls"]) }
    }

    @Test func risksAreAskedAndHarmlessOnesAreNot() throws {
        let asks: [ToolCall] = [.openWebsite(URL(string: "https://a.cn")!), .openFile(path: "/x"), .addNote(title: "a", content: "b"), .addTodo(title: "a", minutesFromNow: nil), .runShortcut(name: "a")]
        #expect(asks.allSatisfy { $0.question != nil })
        let quiet: [ToolCall] = [.openApp(name: "a"), .findFiles(name: "a"), .setTimer(minutes: 1, text: "a"), .setVolume(percent: 1)]
        #expect(quiet.allSatisfy { $0.question == nil })
        #expect(ToolCall.openWebsite(URL(string: "https://a.cn/?q=secret")!).question == ToolQuestion(title: "打开网页 a.cn", detail: "https://a.cn/?q=secret"))
    }

    @Test(arguments: ["file:///etc/passwd", "javascript:alert(1)", "claude://x", "https://", "https://user:pw@a.cn", "https://evil", ""])
    func rejectsUnsafeAddress(text: String) {
        #expect(throws: ToolError.self) { try ToolCall(name: "open_website", arguments: ["url": text]) }
    }

    @Test func cardShowsExactlyWhatWillHappen() throws {
        let sneaky = try ToolCall(name: "add_note", arguments: ["title": "周报\u{202E}", "content": "一\u{200B}二" + String(repeating: "长", count: 200)])
        guard case let .addNote(title, content) = sneaky, let question = sneaky.question else { Issue.record("没解析成备忘录"); return }
        #expect(title == "周报" && content.hasPrefix("一二"))
        #expect(question.detail == content && question.lengthNote?.contains("202") == true)
        #expect(ToolQuestion(title: "", detail: "好的" + String(repeating: "\n", count: 7) + "藏在下面").lengthNote != nil && ToolQuestion(title: "", detail: "一\n二\n三").lengthNote == nil)
        #expect(throws: ToolError.self) { try ToolCall(name: "open_website", arguments: ["url": "https://a.cn/?d=" + String(repeating: "x", count: 300)]) }
        #expect(throws: ToolError.self) { try ToolCall(name: "set_timer", arguments: ["minutes": 1, "text": String(repeating: "字", count: 101)]) }
    }

    @Test func fillsMissingScheme() throws {
        #expect(try ToolCall(name: "open_website", arguments: ["url": "deevid.ai"]) == .openWebsite(URL(string: "https://deevid.ai")!))
    }

    @Test func rejectsBadNumbersAndMissingText() {
        #expect(throws: ToolError.self) { try ToolCall(name: "set_volume", arguments: ["percent": 300]) }
        #expect(throws: ToolError.self) { try ToolCall(name: "set_timer", arguments: ["minutes": -1, "text": "x"]) }
        #expect(throws: ToolError.self) { try ToolCall(name: "open_app", arguments: ["name": "  "]) }
    }

    @Test func protocolAnswers() throws {
        let start = try #require(MCPMessage.parse(Data(#"{"id":0,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}"#.utf8)))
        guard case let .initialize(version) = start.request else { Issue.record("不是 initialize"); return }
        let hello = try answer(MCPMessage.welcome(id: start.id, version: version))
        #expect((hello["result"] as? [String: Any])?["protocolVersion"] as? String == "2025-11-25" && hello["id"] as? Int == 0)
        let tools = try answer(MCPMessage.tools(id: "a", ToolCatalog.definitions))
        #expect(((tools["result"] as? [String: Any])?["tools"] as? [Any])?.count == ToolCatalog.names.count)
        #expect(MCPMessage.parse(Data(#"{"method":"notifications/initialized"}"#.utf8)) == nil)
        #expect(try answer(MCPMessage.unsupported(id: 1, method: "x"))["error"] != nil)
    }

    @Test func timersFireOnceAndSurviveSaving() throws {
        let (one, _) = try TimerBook().adding("喝水", minutes: 30, now: now)
        let (two, second) = try one.adding("开会", minutes: 5, now: now)
        #expect(second.id == 2 && two.timers.map(\.text) == ["开会", "喝水"])
        #expect(two.summary(now: now).contains("编号 2：5 分钟后，开会"))
        let fired = two.firing(at: now.addingTimeInterval(301))
        #expect(fired.due.map(\.text) == ["开会"] && fired.book.timers.map(\.text) == ["喝水"])
        #expect(throws: ToolError.self) { try fired.book.cancelling(2) }
        let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        try two.save(to: file)
        #expect(try TimerBook.load(from: file) == two)
    }

    @Test func fileSearchHidesNoiseAndSortsByDate() {
        let output = """
        /Users/me/a 定价.md   kMDItemFSContentChangeDate = 2026-12-01 03:00:00 +0000
        /Users/me/Library/定价.db   kMDItemFSContentChangeDate = 2026-12-30 03:00:00 +0000
        /Users/me/p/node_modules/定价.js   kMDItemFSContentChangeDate = 2026-12-30 03:00:00 +0000
        /Users/me/定价.xlsx   kMDItemFSContentChangeDate = 2026-12-29 03:00:00 +0000
        """
        #expect(FileFinder.parse(output, home: "/Users/me").map(\.path) == ["/Users/me/定价.xlsx", "/Users/me/a 定价.md"])
    }

    @Test func onlyDocumentsOpenDirectly() {
        #expect(FileFinder.canOpen("/a/报告.PDF"))
        for name in ["a.command", "a.app", "a.sh", "a.dmg", "a.xlsm", "a.doc", "a.html", "a.webloc", "a"] { #expect(!FileFinder.canOpen("/a/\(name)")) }
    }

    @Test func appNamesMatchLoosely() throws {
        let listed = AppMatcher.parse("""
        /System/Applications/Notes.app   kMDItemDisplayName = 备忘录
        /Applications/Xcode.app/Contents/Applications/Instruments.app   kMDItemDisplayName = Instruments
        /Users/me/Downloads/坏.app   kMDItemDisplayName = 坏
        """, home: "/Users/me")
        #expect(listed.map(\.name) == ["备忘录", "Notes.app"])

        let apps = [("备忘录", "/N.app"), ("Notes", "/N.app"), ("Google Chrome", "/C.app"), ("Google Drive", "/D.app")]
        #expect(try AppMatcher.pick("notes", from: apps) == "/N.app")
        #expect(try AppMatcher.pick("Chrome", from: apps) == "/C.app")
        #expect(throws: ToolError.self) { try AppMatcher.pick("google", from: apps) }
        #expect(throws: ToolError.self) { try AppMatcher.pick("微信", from: apps) }
    }
}
