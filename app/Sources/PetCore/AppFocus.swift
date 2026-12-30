import Foundation

/// 你正在用哪个 App、连续用了多久。只看 App 名字，不看内容；离开 5 分钟以上重新计时。
public struct AppFocus: Equatable, Sendable {
    /// 切出去这么久以内再切回来，算没离开过
    static let returnGrace: Double = 120
    static let restSeconds: Double = 300

    private struct Stay: Equatable, Sendable {
        let app: String
        let since: Date
    }

    private let current: Stay?
    private let previous: Stay?
    private let leftPreviousAt: Date?
    private let lastSeen: Date?

    public init() { self.init(current: nil, previous: nil, leftPreviousAt: nil, lastSeen: nil) }
    private init(current: Stay?, previous: Stay?, leftPreviousAt: Date?, lastSeen: Date?) {
        self.current = current
        self.previous = previous
        self.leftPreviousAt = leftPreviousAt
        self.lastSeen = lastSeen
    }

    public var app: String? { current?.app }

    public func minutes(at now: Date) -> Int {
        current.map { max(0, Int(now.timeIntervalSince($0.since) / 60)) } ?? 0
    }

    /// 每秒喂一次当前前台 App；传 nil 表示不知道或不该看。
    public func observing(_ app: String?, now: Date, idleSeconds: Double) -> AppFocus {
        let hasSlept = lastSeen.map { now.timeIntervalSince($0) >= Self.restSeconds } ?? false
        guard let app, idleSeconds < Self.restSeconds else { return AppFocus(current: nil, previous: nil, leftPreviousAt: nil, lastSeen: now) }
        if hasSlept { return AppFocus(current: Stay(app: app, since: now), previous: nil, leftPreviousAt: nil, lastSeen: now) }
        if app == current?.app { return AppFocus(current: current, previous: previous, leftPreviousAt: leftPreviousAt, lastSeen: now) }

        let isQuickReturn = previous?.app == app && leftPreviousAt.map { now.timeIntervalSince($0) < Self.returnGrace } ?? false
        let next = isQuickReturn ? previous : Stay(app: app, since: now)
        return AppFocus(current: next, previous: current, leftPreviousAt: now, lastSeen: now)
    }

    public func line(at now: Date) -> String? {
        guard let app else { return nil }
        let minutes = minutes(at: now)
        return minutes < 2 ? "对方正在用「\(app)」" : "对方正在用「\(app)」，已经 \(minutes) 分钟"
    }
}
