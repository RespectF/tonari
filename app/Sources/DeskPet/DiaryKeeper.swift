import Foundation
import Observation
import PetCore

/// 白天记下要点，到点请模型写成日记，存成一天一个文件。
@MainActor
@Observable
final class DiaryKeeper {
    private static let retrySeconds: Double = 1800
    private static let saveEverySeconds = 60
    /// 这么久没碰键盘鼠标就不算在用电脑
    private static let awayAfterSeconds: Double = 60

    private(set) var entries: [DiaryEntry] = []
    private(set) var isWriting = false
    private(set) var hasUnread = false
    /// 写好了还没告诉你
    @ObservationIgnored private(set) var news: DiaryEntry?

    @ObservationIgnored private let paths: PetPaths
    @ObservationIgnored private let task: ModelTask
    @ObservationIgnored private var character = CharacterStore.defaultID
    @ObservationIgnored private var book = DayBook()
    @ObservationIgnored private var retryAt = Date.distantPast
    @ObservationIgnored private var unsavedSeconds = 0
    @ObservationIgnored private(set) var lastFailure: String?

    init(paths: PetPaths) {
        self.paths = paths
        task = ModelTask(paths: paths)
    }

    private var folder: URL { paths.diary(of: character) }
    private var readKey: String { "diaryReadDay.\(character)" }

    /// 换人就换一本日记；写到一半的作废，由新来的写。
    func use(character: String) {
        task.stop()
        (self.character, isWriting, news) = (character, false, nil)
        reloadEntries()
    }

    var latest: DiaryEntry? { entries.last }
    var hasDue: Bool { book.due(at: Date()) != nil }

    func load() {
        do { book = try DayBook.load(from: paths.dayBook) } catch { Log.note("当天记录读取失败，从头记：\(error)") }
    }

    func stop() {
        task.stop()
        saveBook()
    }

    func reloadEntries() {
        do { entries = try DiaryStore.load(from: folder) } catch { Log.note("日记读取失败：\(error)") }
        hasUnread = latest.map { $0.day > UserDefaults.standard.string(forKey: readKey) ?? "" } ?? false
    }

    func markRead() {
        news = nil
        hasUnread = false
        if let latest { UserDefaults.standard.set(latest.day, forKey: readKey) }
    }

    func markAnnounced() { news = nil }

    // MARK: 记录

    func record(_ event: DayLog.Event, at now: Date = Date()) {
        book = book.recording(event, at: now)
        saveBook()
    }

    /// 每秒一次：记下在用什么，看看是不是该写了。
    func everySecond(now: Date, idleSeconds: Double, app: String?, isOn: Bool, sheet: CharacterSheet, me: UserProfile, history: ChatHistory) {
        guard isOn else {
            if !book.logs.isEmpty { forgetDay() }
            return
        }
        if idleSeconds < Self.awayAfterSeconds {
            book = book.recording(.active(seconds: 1, app: app), at: now)
            unsavedSeconds += 1
            if unsavedSeconds >= Self.saveEverySeconds { saveBook() }
        }
        if !isWriting, now >= retryAt, let log = book.due(at: now) { write(log, sheet: sheet, me: me, history: history) }
    }

    /// 关掉日记时，没写成的记录一起删掉。
    private func forgetDay() {
        task.stop()
        isWriting = false
        book = DayBook()
        saveBook()
    }

    private func saveBook() {
        unsavedSeconds = 0
        do { try book.save(to: paths.dayBook) } catch { Log.note("当天记录保存失败：\(error)") }
    }

    // MARK: 写

    private func write(_ log: DayLog, sheet: CharacterSheet, me: UserProfile, history: ChatHistory) {
        let isWritten = FileManager.default.fileExists(atPath: DiaryStore.file(for: log.day, in: folder).path)
        guard !isWritten, log.isWorthWriting || DiaryPrompt.hasChat(on: log.day, in: history) else {
            finish(log.day)
            return
        }
        isWriting = true
        let material = DiaryPrompt.material(for: log, of: character, history: history, earlier: entries)
        task.ask(material, system: DiaryPrompt.systemPrompt(sheet, me: me), brain: sheet.brain) { [weak self] in self?.receive($0, day: log.day) }
    }

    private func receive(_ result: Result<String, any Error>, day: String) {
        do {
            let reply = try result.get()
            guard let text = DiaryPrompt.accept(reply) else { throw ToolError("写出来的内容长度不对（\(reply.count) 字）") }
            let entry = DiaryEntry(day: day, text: text)
            try DiaryStore.save(entry, in: folder)
            finish(day)
            reloadEntries()
            news = entry
        } catch {
            fail(error.localizedDescription)
        }
    }

    private func finish(_ day: String) {
        book = book.removing(day)
        saveBook()
        isWriting = false
    }

    /// 没写成就过半小时再试，当天的记录还留着。
    private func fail(_ reason: String) {
        Log.note("日记没写成，稍后再试：\(reason)")
        lastFailure = reason
        retryAt = Date().addingTimeInterval(Self.retrySeconds)
        isWriting = false
    }

    // MARK: 截图用

    func preview(_ entries: [DiaryEntry], isWriting: Bool = false) {
        (self.entries, self.isWriting) = (entries, isWriting)
        hasUnread = !entries.isEmpty
    }
}
