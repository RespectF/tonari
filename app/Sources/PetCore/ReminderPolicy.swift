import Foundation

public enum Reminder: Equatable, Sendable {
    case takeBreak(minutes: Int)
    case lateNight
}

/// 纯本地计时，不调模型、不花额度。离开 5 分钟以上算休息过。
public struct ReminderPolicy: Equatable, Sendable {
    static let restSeconds: Double = 300
    static let lateHours = 0..<5

    private let activeSince: Date?
    private let lastLateNight: Date?
    private let lastSeen: Date?

    public init() { self.init(activeSince: nil, lastLateNight: nil, lastSeen: nil) }
    private init(activeSince: Date?, lastLateNight: Date?, lastSeen: Date?) {
        self.activeSince = activeSince
        self.lastLateNight = lastLateNight
        self.lastSeen = lastSeen
    }

    public func advanced(now: Date, idleSeconds: Double, breakMinutes: Int, calendar: Calendar = .civil)
        -> (policy: ReminderPolicy, reminder: Reminder?) {
        guard idleSeconds < Self.restSeconds else {
            return (ReminderPolicy(activeSince: nil, lastLateNight: lastLateNight, lastSeen: now), nil)
        }
        // 合盖睡眠期间不会计时，醒来发现隔了很久，也算休息过
        let hasSlept = lastSeen.map { now.timeIntervalSince($0) >= Self.restSeconds } ?? false
        let since = hasSlept ? now : (activeSince ?? now)
        if breakMinutes > 0, now.timeIntervalSince(since) >= Double(breakMinutes * 60) {
            return (ReminderPolicy(activeSince: now, lastLateNight: lastLateNight, lastSeen: now), .takeBreak(minutes: breakMinutes))
        }
        let isLate = Self.lateHours.contains(calendar.component(.hour, from: now))
        let remindedTonight = lastLateNight.map { calendar.isDate($0, inSameDayAs: now) } ?? false
        if isLate, !remindedTonight {
            return (ReminderPolicy(activeSince: since, lastLateNight: now, lastSeen: now), .lateNight)
        }
        return (ReminderPolicy(activeSince: since, lastLateNight: lastLateNight, lastSeen: now), nil)
    }
}
