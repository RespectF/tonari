import Foundation

public struct PetTimer: Codable, Equatable, Sendable {
    public let id: Int
    public let text: String
    public let dueAt: Date
}

/// 你让她记着的提醒，存在本机，重启不丢。
public struct TimerBook: Codable, Equatable, Sendable {
    static let maxCount = 50

    public let timers: [PetTimer]

    public init(timers: [PetTimer] = []) { self.timers = timers.sorted { $0.dueAt < $1.dueAt } }

    public func adding(_ text: String, minutes: Double, now: Date) throws -> (book: TimerBook, timer: PetTimer) {
        guard timers.count < Self.maxCount else { throw ToolError("提醒太多了，先取消几个") }
        let timer = PetTimer(id: (timers.map(\.id).max() ?? 0) + 1, text: text, dueAt: now.addingTimeInterval(minutes * 60))
        return (TimerBook(timers: timers + [timer]), timer)
    }

    public func cancelling(_ id: Int) throws -> TimerBook {
        guard timers.contains(where: { $0.id == id }) else { throw ToolError("没有编号 \(id) 的提醒") }
        return TimerBook(timers: timers.filter { $0.id != id })
    }

    public func firing(at now: Date) -> (book: TimerBook, due: [PetTimer]) {
        (TimerBook(timers: timers.filter { $0.dueAt > now }), timers.filter { $0.dueAt <= now })
    }

    public func summary(now: Date) -> String {
        guard !timers.isEmpty else { return "现在没有提醒" }
        return inSourceText { timers.map { "编号 \($0.id)：\(ToolCall.spoken(minutes: max(0, $0.dueAt.timeIntervalSince(now) / 60)))后，\($0.text)" }.joined(separator: "\n") }
    }

    public static func load(from file: URL) throws -> TimerBook {
        guard FileManager.default.fileExists(atPath: file.path) else { return TimerBook() }
        return try JSONDecoder().decode(TimerBook.self, from: Data(contentsOf: file))
    }

    public func save(to file: URL) throws { try JSONEncoder().encode(self).write(to: file, options: .atomic) }
}
