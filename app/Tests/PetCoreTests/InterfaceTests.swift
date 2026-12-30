import CoreGraphics
import Foundation
import Testing
@testable import PetCore

private func date(_ text: String) -> Date {
    let parts = text.split(whereSeparator: { " -:".contains($0) }).compactMap { Int($0) }
    return Calendar.civil.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4])) ?? .distantPast
}

@Suite struct ChatTimelineTests {
    private let now = date("2026-12-30 20:00")

    private func rows(_ times: String...) -> [String] {
        let messages = times.map { ChatMessage(role: .pet, text: $0, date: date($0)) }
        return ChatTimeline.rows(messages, now: now).map { row in
            switch row {
            case let .time(_, label): "〔\(label)〕"
            case let .message(message): String(message.text.suffix(5))
            }
        }
    }

    @Test func closeMessagesShareOneTime() {
        #expect(rows("2026-12-30 14:20", "2026-12-30 14:25", "2026-12-30 15:10") == ["〔14:20〕", "14:20", "14:25", "〔15:10〕", "15:10"])
    }

    @Test func olderDaysSayWhichDay() {
        #expect(rows("2025-12-31 09:05", "2026-12-28 09:05", "2026-12-29 23:59", "2026-12-30 00:01").filter { $0.hasPrefix("〔") }
            == ["〔2025 年 12 月 31 日 09:05〕", "〔12 月 28 日 09:05〕", "〔昨天 23:59〕", "〔00:01〕"])
    }

    @Test func rowsKeepTheirIdentityWhenOldOnesDropOff() {
        let messages = ["2026-12-30 10:00", "2026-12-30 12:00"].map { ChatMessage(role: .user, text: $0, date: date($0)) }
        let (all, late) = (ChatTimeline.rows(messages, now: now), ChatTimeline.rows(Array(messages.dropFirst()), now: now))
        #expect(Array(all.suffix(2)).map(\.id) == late.map(\.id))
        #expect(Set(all.map(\.id)).count == all.count)
    }
}

@Suite struct ChatMessageNoteTests {
    @Test func oldRecordsWithoutTheMarkStillLoad() throws {
        let old = #"{"id":"5E1F5B5A-0E5C-4A8B-9B8A-0D6C2B2F1A11","role":"pet","text":"在呢","date":0}"#
        let message = try JSONDecoder().decode(ChatMessage.self, from: Data(old.utf8))
        #expect(!message.isNote && message.text == "在呢")
    }

    @Test func noteMarkSurvivesSaving() throws {
        let note = ChatMessage(role: .pet, text: "已记住：不吃香菜", isNote: true)
        #expect(try JSONDecoder().decode(ChatMessage.self, from: JSONEncoder().encode(note)) == note)
    }

    @Test func removingOnlyTakesThatOne() {
        let (first, second) = (ChatMessage(role: .user, text: "在吗"), ChatMessage(role: .user, text: "在吗"))
        #expect(ChatHistory(messages: [first, second]).removing(second.id).messages == [first])
    }
}

@Suite struct BubblePlacementTests {
    private let area = CGRect(x: 0, y: 0, width: 1440, height: 800)
    private let small = CGSize(width: 200, height: 90)
    private let chat = CGSize(width: 372, height: 500)

    private func place(_ bubble: CGSize, pet: CGRect, margin: CGFloat = 20) -> BubblePlacement {
        BubblePlacement(bubble: bubble, pet: pet, area: area, margin: margin)
    }

    @Test func staysAboveWhenThereIsRoom() {
        let spot = place(small, pet: CGRect(x: 600, y: 0, width: 180, height: 270))
        #expect(spot.side == .above && spot.tail == 0)
        #expect(spot.origin.x == 590 && spot.origin.y == 240)
    }

    @Test func goesBelowNearTheTop() {
        let spot = place(small, pet: CGRect(x: 600, y: 530, width: 180, height: 270))
        #expect(spot.side == .below && spot.origin.y + small.height > 530 && spot.origin.y < 530)
    }

    /// 屏幕角上气泡被推回来，尾巴还得指着她
    @Test func tailFollowsHerIntoTheCorner() {
        let pet = CGRect(x: 1300, y: 0, width: 140, height: 270)
        let spot = place(small, pet: pet)
        #expect(spot.origin.x == area.maxX - small.width + 20)
        #expect(abs(spot.origin.x + small.width / 2 + spot.tail - pet.midX) < 0.5)
    }

    /// 上下都放不下时站到旁边，不盖住她
    @Test(arguments: [CGRect(x: 1200, y: 0, width: 240, height: 360), CGRect(x: 10, y: 200, width: 240, height: 360)])
    func tallChatGoesBesideHer(pet: CGRect) {
        let spot = place(chat, pet: pet)
        #expect(spot.side == (pet.minX > 700 ? .left : .right))
        let visible = CGRect(origin: spot.origin, size: chat).insetBy(dx: 20, dy: 20)
        #expect(!visible.intersects(pet.insetBy(dx: 8, dy: 0)) && area.contains(visible))
    }

    @Test func tinyScreenStillKeepsTheBubbleInside() {
        let tiny = CGRect(x: 0, y: 0, width: 420, height: 460)
        let spot = BubblePlacement(bubble: chat, pet: CGRect(x: 100, y: 0, width: 240, height: 360), area: tiny, margin: 20)
        #expect(spot.origin.x >= tiny.minX - 20 && spot.origin.y <= tiny.maxY)
    }
}

@Suite struct SmallWordsTests {
    private func summary(_ states: [WorkState]) -> WorkSummary {
        let now = Date(timeIntervalSince1970: 1_000)
        return WorkSummary(statuses: states.enumerated().map { SessionStatus(sessionID: "\($0)", state: $1, project: "站\($0)", updatedAt: 990) }, now: now)
    }

    @Test func workNewsIsNilWhenNothingRuns() {
        #expect(summary([]).news == nil && summary([.done]).news == nil)
        #expect(summary([.working]).news == "「站0」在干活")
        #expect(summary([.working, .waiting]).news == "「站1」在等你，「站0」在干活")
    }

    @Test func longerWordsStayLonger() {
        #expect(PetLines.readingSeconds("好") == 10)
        #expect(PetLines.readingSeconds(String(repeating: "字", count: 120)) > 25)
        #expect(PetLines.readingSeconds(String(repeating: "字", count: 9_000)) == 60)
        #expect(PetLines.readingSeconds("好", atLeast: 20) == 20)
    }

    @Test func onlyWebAddressesBecomeLinks() {
        let text = ChatLinks.linked("看 https://example.com/a?b=1 ，别点 file:///etc/passwd 和 javascript:alert(1)，邮箱 a@b.com")
        #expect(text.runs.compactMap(\.link).map(\.absoluteString) == ["https://example.com/a?b=1"])
        #expect(String(text.characters).contains("a@b.com"))
        #expect(ChatLinks.linked("没有链接").runs.compactMap(\.link).isEmpty)
    }
}

@Suite struct AttachmentRecallTests {
    @Test func rememberedAttachmentsStillCountAsOutside() {
        let filler = (0..<40).map { ChatMessage(role: .pet, text: "第 \($0) 句") }
        let file = ChatMessage(role: .user, text: SharedFile.note("合同.pdf", text: "看看"))
        let shot = ChatMessage(role: .user, text: PromptBuilder.peekNote("「Xcode」窗口", text: "怎么了"))
        #expect(PromptBuilder.recallsAttachment(ChatHistory(messages: filler + [file])) && PromptBuilder.recallsAttachment(ChatHistory(messages: [shot])))
        // 早就滚出提示词的不算，她自己说的也不算
        #expect(!PromptBuilder.recallsAttachment(ChatHistory(messages: [file] + filler)))
        #expect(!PromptBuilder.recallsAttachment(ChatHistory(messages: [ChatMessage(role: .pet, text: file.text)])))
    }

    @Test func memoryLengthMatchesTheLimit() {
        let family = "👨‍👩‍👧"
        #expect(MemoryBook.length(of: " \(family)\n") == family.unicodeScalars.count)
        #expect(MemoryBook().adding(String(repeating: "字", count: MemoryBook.maxLength + 1), at: Date()).notes.isEmpty)
    }
}

@Suite struct HeardFromTests {
    @Test func tellsWhenEachCoderLastSpoke() {
        let now = Date(timeIntervalSince1970: 100_000)
        func status(_ source: String?, _ project: String, ago: Double) -> SessionStatus {
            SessionStatus(sessionID: UUID().uuidString, state: .done, project: project, updatedAt: 100_000 - ago, source: source)
        }
        // 从新到旧，和 StatusStore 读出来的顺序一样；旧插件没写来源的算 Claude Code
        let heard = StatusStore.heard(from: [status("codex", "站点", ago: 20), status(nil, "OPC", ago: 600), status("claude-code", "旧的", ago: 9_000)], now: now)
        #expect(heard == ["codex": "刚刚收到「站点」的消息", "claude-code": "10 分钟前收到「OPC」的消息"])
        #expect(StatusStore.heard(from: [status("deepseek-harness", "a", ago: 7_300)], now: now)["deepseek-harness"] == "2 小时前收到「a」的消息")
    }
}
