import Foundation

public enum WorkState: String, Codable, Sendable {
    case started, working, waiting, done
}

/// 一个 Claude Code 会话的最新状态，由插件 hook 写入，一个会话一个文件。
public struct SessionStatus: Codable, Equatable, Sendable {
    public let sessionID: String
    public let state: WorkState
    public let project: String
    public let updatedAt: Double
    /// 会话所在的 App（终端或 Claude 桌面端），点气泡时切回去。
    public let hostApp: String?
    /// 来自哪个编程助手；旧插件写的没有这一项
    public let source: String?
    /// 用户最近一次发话的时间，用来算这一轮跑了多久。
    public let turnStartedAt: Double?

    enum CodingKeys: String, CodingKey {
        case sessionID = "session_id", state, project, source, updatedAt = "updated_at", hostApp = "host_app"
        case turnStartedAt = "turn_started_at"
    }

    public init(sessionID: String, state: WorkState, project: String, updatedAt: Double, hostApp: String? = nil, source: String? = nil, turnStartedAt: Double? = nil) {
        self.sessionID = sessionID
        self.state = state
        self.project = project
        self.updatedAt = updatedAt
        self.hostApp = hostApp
        self.source = source
        self.turnStartedAt = turnStartedAt
    }

    private static let maxProjectLength = 40

    /// 项目名就是文件夹名，谁都能起；去掉换行、括号和看不见的字，免得混进她的提示里当成别的话。
    var withPlainProject: SessionStatus {
        let plain = ToolCall.visible(project).components(separatedBy: CharacterSet(charactersIn: " \n\t[]【】「」")).filter { !$0.isEmpty }.joined(separator: " ")
        return SessionStatus(sessionID: sessionID, state: state, project: plain.isEmpty ? L("未命名") : String(plain.prefix(Self.maxProjectLength)),
                             updatedAt: updatedAt, hostApp: hostApp, source: source, turnStartedAt: turnStartedAt)
    }

    /// Codex 会先报“等确认”，再由它自己的自动审批放行；等几秒还没放行才当真。
    static let settleSeconds: Double = 3

    func settled(at now: Date) -> SessionStatus {
        guard state == .waiting, source == "codex", now.timeIntervalSince1970 - updatedAt < Self.settleSeconds else { return self }
        return SessionStatus(sessionID: sessionID, state: .working, project: project, updatedAt: updatedAt, hostApp: hostApp, source: source, turnStartedAt: turnStartedAt)
    }
}

public enum StatusStore {
    static let discardAfterSeconds: Double = 24 * 3600

    /// 读目录里所有会话状态；写坏的文件跳过，超过一天的顺手删掉。
    public static func load(from directory: URL, now: Date) throws -> [SessionStatus] {
        let files = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
        return files.compactMap { file in
            guard let data = try? Data(contentsOf: file),
                  let status = try? JSONDecoder().decode(SessionStatus.self, from: data) else { return nil }
            guard now.timeIntervalSince1970 - status.updatedAt < discardAfterSeconds else {
                try? FileManager.default.removeItem(at: file)
                return nil
            }
            return status.withPlainProject.settled(at: now)
        }
        .sorted { $0.updatedAt > $1.updatedAt }
    }

    /// 每个编程助手最近一次报信是什么时候；`statuses` 从新到旧。没有的就是一天内没收到过
    public static func heard(from statuses: [SessionStatus], now: Date) -> [String: String] {
        Dictionary(statuses.map { ($0.source ?? "claude-code", L("{when}收到「{project}」的消息", ["when": ago(now.timeIntervalSince1970 - $0.updatedAt), "project": $0.project])) }, uniquingKeysWith: { newest, _ in newest })
    }

    private static func ago(_ seconds: Double) -> String {
        if seconds < 60 { return L("刚刚") }
        return seconds < 3600 ? L("{count} 分钟前", ["count": "\(Int(seconds / 60))"]) : L("{count} 小时前", ["count": "\(Int(seconds / 3600))"])
    }
}

/// 当前有效的工作概况。按 Esc 打断、点了批准都不会触发 hook，所以久未更新的状态视为已过去。
public struct WorkSummary: Equatable, Sendable {
    static let workingExpiresAfter: Double = 15 * 60
    static let waitingExpiresAfter: Double = 10 * 60

    public let working: [SessionStatus]
    public let waiting: [SessionStatus]

    public static let empty = WorkSummary(statuses: [], now: .distantPast)

    public init(statuses: [SessionStatus], now: Date) {
        let time = now.timeIntervalSince1970
        working = statuses.filter { $0.state == .working && time - $0.updatedAt < Self.workingExpiresAfter }
        waiting = statuses.filter { $0.state == .waiting && time - $0.updatedAt < Self.waitingExpiresAfter }
    }

    /// 告诉她的那句；`coder` 是当前角色接的编程助手
    public func line(coder: String) -> String { inSourceText { news } ?? "\(coder) 现在没有任务在跑" }

    /// 谁在等你、谁在干活；都没有就是 nil
    public var news: String? {
        let parts = [
            waiting.isEmpty ? nil : L("{names}在等你", ["names": Self.names(waiting)]),
            working.isEmpty ? nil : L("{names}在干活", ["names": Self.names(working)]),
        ].compactMap { $0 }
        return parts.isEmpty ? nil : joinedPhrases(parts)
    }

    private static func names(_ items: [SessionStatus]) -> String {
        let unique = items.map(\.project).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        guard let first = unique.first else { return "" }
        let shown = unique.count > 1 ? L("「{first}」「{second}」", ["first": first, "second": unique[1]]) : L("「{name}」", ["name": first])
        return unique.count > 2 ? L("{names}等 {count} 个项目", ["names": shown, "count": "\(unique.count)"]) : shown
    }
}
