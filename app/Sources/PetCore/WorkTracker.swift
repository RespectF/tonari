import Foundation

public enum WorkEvent: Equatable, Sendable {
    case finished(project: String, seconds: Double, hostApp: String?)
    case needsYou(project: String, hostApp: String?)
}

/// 比较前后两次状态，得出值得告诉用户的变化。首次读取只记录，不播报旧事。
public struct WorkTracker: Equatable, Sendable {
    private let states: [String: WorkState]?

    public init() { states = nil }
    private init(states: [String: WorkState]) { self.states = states }

    public func advanced(with statuses: [SessionStatus]) -> (tracker: WorkTracker, events: [WorkEvent]) {
        let next = Dictionary(statuses.map { ($0.sessionID, $0.state) }, uniquingKeysWith: { first, _ in first })
        guard let states else { return (WorkTracker(states: next), []) }
        let events = statuses.compactMap { status -> WorkEvent? in
            let old = states[status.sessionID]
            guard old != status.state else { return nil }
            switch status.state {
            case .waiting:
                return .needsYou(project: status.project, hostApp: status.hostApp)
            case .done where old == .working || old == .waiting:
                let seconds = status.turnStartedAt.map { max(0, status.updatedAt - $0) } ?? 0
                return .finished(project: status.project, seconds: seconds, hostApp: status.hostApp)
            case .started, .working, .done:
                return nil
            }
        }
        return (WorkTracker(states: next), events)
    }
}
