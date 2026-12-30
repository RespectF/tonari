import Foundation
import Testing
@testable import PetCore

@Suite struct DiaryTests {
    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        Calendar(identifier: .gregorian).date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute))!
    }

    @Test func dayTurnsOverAtTen() {
        #expect(DiaryClock.day(of: at(30, 21, 59)) == "2026-12-30")
        #expect(DiaryClock.day(of: at(30, 22)) == "2026-12-31")
        #expect(DiaryClock.day(of: at(31, 23)) == "2027-01-01")
        #expect(DiaryClock.title(of: "2026-12-30") == "12 月 30 日 周三")
    }

    @Test func dueAtTenOrNextStartAndKeepsLateNightForTomorrow() {
        let book = DayBook().recording(.active(seconds: 900, app: "Xcode"), at: at(30, 15))
        #expect(book.due(at: at(30, 21)) == nil)
        #expect(book.due(at: at(30, 22))?.day == "2026-12-30")
        #expect(book.due(at: at(31, 9))?.apps == ["Xcode": 900])
        let later = book.recording(.active(seconds: 60, app: nil), at: at(30, 23))
        #expect(later.logs.map(\.day) == ["2026-12-30", "2026-12-31"] && later.logs[1].lateSeconds == 60)
        #expect(later.removing("2026-12-30").due(at: at(31, 9)) == nil)
    }

    @Test func quietDaysAreNotWorthWriting() {
        #expect(!DayLog(day: "2026-12-30").isWorthWriting)
        #expect(DayBook().recording(.dizzy(who: "claude"), at: at(30, 15)).logs[0].isWorthWriting)
    }

    @Test func materialUsesOnlyThatDay() {
        let book = [DayLog.Event.active(seconds: 7200, app: "飞书"), .finished(project: "OPC", seconds: 600), .finished(project: "OPC", seconds: 1200), .dizzy(who: "claude")]
            .reduce(DayBook()) { $0.recording($1, at: at(30, 15)) }
        let history = ChatHistory(messages: [
            ChatMessage(role: .user, text: "昨天的话", date: at(29, 12)),
            ChatMessage(role: .user, text: "需求又\n改了", date: at(30, 12)),
            ChatMessage(role: .pet, text: "夜里的话", date: at(30, 23)),
        ])
        let text = DiaryPrompt.material(for: book.logs[0], of: "claude", history: history, earlier: [DiaryEntry(day: "2026-12-29", text: "茶凉了")])
        #expect(text.contains("飞书 2 小时") && text.contains("「OPC」2 次，共 30 分钟") && text.contains("晃晕 1 次") && text.contains("对方没来哄"))
        #expect(text.contains("对方：需求又 改了") && text.contains("茶凉了"))
        #expect(!text.contains("昨天的话") && !text.contains("夜里的话"))
        // 晃的是小克，换小鲸来写就不该提
        #expect(!DiaryPrompt.material(for: book.logs[0], of: "deepseek", history: history, earlier: []).contains("晃晕"))
        #expect(DiaryPrompt.hasChat(on: "2026-12-30", in: history) && !DiaryPrompt.hasChat(on: "2026-12-31", in: history))
    }

    @Test func rejectsRepliesThatAreNotADiary() {
        #expect(DiaryPrompt.accept("不行") == nil)
        #expect(DiaryPrompt.accept(String(repeating: "长", count: 1300)) == nil)
        #expect(DiaryPrompt.accept("[周三 22:00] " + String(repeating: "今", count: 80))?.first == "今")
    }

    @Test func storesOneFilePerDayAndSkipsOthers() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        #expect(try DiaryStore.load(from: folder).isEmpty)
        try DiaryStore.save(DiaryEntry(day: "2026-12-30", text: "第二天"), in: folder)
        try DiaryStore.save(DiaryEntry(day: "2026-12-29", text: "第一天"), in: folder)
        try Data("x".utf8).write(to: folder.appending(path: "随手记.md"))
        #expect(try DiaryStore.load(from: folder).map(\.text) == ["第一天", "第二天"])
    }

    @Test func chatKnowsLatestDiaryAndMood() {
        let prompt = PromptBuilder.systemPrompt(CharacterSheet(name: "小克"), tools: true, history: ChatHistory(), diary: DiaryEntry(day: "2026-12-30", text: "今天被晃了"))
        #expect(prompt.contains("12 月 30 日 周三") && prompt.contains("今天被晃了"))
        let message = PromptBuilder.userMessage("在吗", now: at(30, 9), work: "", feeling: "你正在赌气")
        #expect(message.contains("，你正在赌气]"))
    }
}
