import Foundation
import PetCore

/// 她自己就能办的事：定提醒、记事、惦记。不碰别的 App，也不出本机。
@MainActor
final class Errands {
    private let paths: PetPaths
    private let memory: MemoryKeeper
    private let care: CareKeeper
    private var timers = TimerBook()
    /// 办成了由程序在聊天里留一条，不靠她自己说，免得背着你改
    var onNote: ((String) -> Void)?

    init(paths: PetPaths, memory: MemoryKeeper, care: CareKeeper) { (self.paths, self.memory, self.care) = (paths, memory, care) }

    func load() throws {
        do { timers = try TimerBook.load(from: paths.timers) } catch {
            // 改名留底，免得下次定提醒把它覆盖掉
            let backup = paths.timers.deletingLastPathComponent().appending(path: "timers.broken-\(Int(Date().timeIntervalSince1970)).json")
            try? FileManager.default.moveItem(at: paths.timers, to: backup)
            throw error
        }
    }

    /// 到点的提醒；没有就是空的
    func due(at now: Date) -> [PetTimer] {
        let step = timers.firing(at: now)
        guard !step.due.isEmpty else { return [] }
        timers = step.book
        do { try timers.save(to: paths.timers) } catch { Log.note("提醒保存失败：\(error)") }
        return step.due
    }

    /// 看过文件或截图后，里面可能藏着骗她的话：会留下来或删掉东西的事都先问你。
    func question(for call: ToolCall) -> ToolQuestion? {
        switch call {
        case let .remember(text): ToolQuestion(title: "记住一件事", detail: text)
        case let .forget(id): ToolQuestion(title: "忘掉一件事", detail: memory.book.notes.first { $0.id == id }?.text ?? "编号 \(id)")
        case let .followUp(about, day, hour): ToolQuestion(title: "记下来，到时候问你", detail: "\(about)\n\(day) \(hour) 点后")
        case let .dropFollowUp(id): ToolQuestion(title: "不再惦记一件事", detail: care.book.items.first { $0.id == id }?.about ?? "编号 \(id)")
        case let .setTimer(minutes, text): ToolQuestion(title: "定一个提醒", detail: "\(ToolCall.spoken(minutes: minutes))后：\(text)")
        case let .cancelTimer(id): ToolQuestion(title: "取消一个提醒", detail: timers.timers.first { $0.id == id }?.text ?? "编号 \(id)")
        default: nil
        }
    }

    /// 不归这里管的返回 nil
    func run(_ call: ToolCall, config: PetConfig, now: Date) throws -> String? {
        switch call {
        case let .setTimer(minutes, text): return try setTimer(text, minutes: minutes, now: now)
        case .listTimers: return timers.summary(now: now)
        case let .cancelTimer(id): return try cancelTimer(id)
        case let .remember(text):
            guard config.memory else { throw ToolError("对方关掉了长期记忆") }
            return try remember(text, now: now)
        case let .forget(id):
            guard let note = memory.book.notes.first(where: { $0.id == id }) else { throw ToolError("没有编号 \(id) 的记忆") }
            try memory.change { $0.removing(id) }
            onNote?("📒 已忘掉：\(note.text)")
            return "忘掉了"
        case let .followUp(about, day, hour):
            guard config.care else { throw ToolError("对方关掉了「惦记我提过的事」") }
            let item = try care.add(about, day: day, hour: hour, now: now)
            onNote?("📌 会惦记着：\(about)，\(item.when())问你")
            return "记下了，编号 \(item.id)，\(item.when())你会主动问"
        case let .dropFollowUp(id):
            guard let item = care.book.items.first(where: { $0.id == id }) else { throw ToolError("惦记清单里没有编号 \(id)") }
            try care.remove(id)
            onNote?("📌 不惦记了：\(item.about)")
            return "去掉了"
        default: return nil
        }
    }

    private func setTimer(_ text: String, minutes: Double, now: Date) throws -> String {
        let step = try timers.adding(text, minutes: minutes, now: now)
        try step.book.save(to: paths.timers)
        timers = step.book
        let time = step.timer.dueAt.formatted(date: .omitted, time: .shortened)
        onNote?("⏰ \(time) 提醒：\(text)")
        return "记下了，编号 \(step.timer.id)，\(time) 提醒"
    }

    private func cancelTimer(_ id: Int) throws -> String {
        let text = timers.timers.first { $0.id == id }?.text ?? ""
        let next = try timers.cancelling(id)
        try next.save(to: paths.timers)
        timers = next
        onNote?("⏰ 已取消提醒：\(text)")
        return "已取消"
    }

    private func remember(_ text: String, now: Date) throws -> String {
        let before = memory.book
        try memory.change { $0.adding(text, at: now) }
        guard memory.book != before else { return "这件事已经记着了" }
        onNote?("📒 已记住：\(text)")
        return "记下了"
    }
}
