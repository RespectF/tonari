import Foundation

/// 日记的一天从前一晚 22 点算到当晚 22 点：到点就写，之后的事归下一篇。
public enum DiaryClock {
    public static let writingHour = 22
    static let lateUntilHour = 5
    private static var calendar: Calendar { Calendar(identifier: .gregorian) }

    /// 形如 `2026-12-30`，可直接比先后。
    public static func day(of date: Date) -> String {
        let shifted = calendar.date(byAdding: .hour, value: 24 - writingHour, to: date) ?? date
        let parts = calendar.dateComponents([.year, .month, .day], from: shifted)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// 22 点以后到凌晨，算头天晚上的熬夜
    static func isLate(_ date: Date) -> Bool {
        let hour = calendar.component(.hour, from: date)
        return hour >= writingHour || hour < lateUntilHour
    }

    /// `12 月 30 日 周三`
    public static func title(of day: String) -> String {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let date = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return day }
        let weekday = ["日", "一", "二", "三", "四", "五", "六"][calendar.component(.weekday, from: date) - 1]
        return "\(parts[1]) 月 \(parts[2]) 日 周\(weekday)"
    }
}

/// 一天里她看到的事，只记日记要用的：App 名和时长、跑完的任务、和她的互动。
public struct DayLog: Codable, Equatable, Sendable {
    public struct TaskNote: Codable, Equatable, Sendable {
        public let project: String
        public let seconds: Double
    }

    static let maxTasks = 100
    static let minimumActiveSeconds = 600

    public let day: String
    public private(set) var activeSeconds = 0
    public private(set) var lateSeconds = 0
    public private(set) var apps: [String: Int] = [:]
    public private(set) var tasks: [TaskNote] = []
    /// 按角色分开记，换了人不会算到别人头上
    public private(set) var dizzyTimes: [String: Int] = [:]
    public private(set) var forgivenTimes: [String: Int] = [:]
    public private(set) var breakReminders = 0

    public init(day: String) { self.day = day }

    /// 什么都没发生的日子不写
    public var isWorthWriting: Bool { activeSeconds >= Self.minimumActiveSeconds || !tasks.isEmpty || !dizzyTimes.isEmpty }

    public enum Event: Equatable, Sendable {
        case active(seconds: Int, app: String?)
        case finished(project: String, seconds: Double)
        case dizzy(who: String), forgiven(who: String), breakReminder
    }

    func adding(_ event: Event, at now: Date) -> DayLog {
        var next = self
        switch event {
        case let .active(seconds, app):
            next.activeSeconds += seconds
            if DiaryClock.isLate(now) { next.lateSeconds += seconds }
            if let app { next.apps[app, default: 0] += seconds }
        case let .finished(project, seconds): next.tasks = Array((tasks + [TaskNote(project: project, seconds: seconds)]).suffix(Self.maxTasks))
        case let .dizzy(who): next.dizzyTimes[who, default: 0] += 1
        case let .forgiven(who): next.forgivenTimes[who, default: 0] += 1
        case .breakReminder: next.breakReminders += 1
        }
        return next
    }
}

/// 今天的记录，加上到点了还没写成日记的前几天；写完就删。
public struct DayBook: Codable, Equatable, Sendable {
    static let maxLogs = 4

    public let logs: [DayLog]

    public init(logs: [DayLog] = []) { self.logs = Array(logs.sorted { $0.day < $1.day }.suffix(Self.maxLogs)) }

    public func recording(_ event: DayLog.Event, at now: Date) -> DayBook {
        let today = DiaryClock.day(of: now)
        let log = logs.first { $0.day == today } ?? DayLog(day: today)
        return DayBook(logs: logs.filter { $0.day != today } + [log.adding(event, at: now)])
    }

    /// 该写而没写的最早一天；关机错过的，下次开机补上。
    public func due(at now: Date) -> DayLog? { logs.first { $0.day < DiaryClock.day(of: now) } }

    public func removing(_ day: String) -> DayBook { DayBook(logs: logs.filter { $0.day != day }) }

    public static func load(from file: URL) throws -> DayBook {
        guard FileManager.default.fileExists(atPath: file.path) else { return DayBook() }
        return try JSONDecoder().decode(DayBook.self, from: Data(contentsOf: file))
    }

    public func save(to file: URL) throws { try JSONEncoder().encode(self).write(to: file, options: .atomic) }
}
