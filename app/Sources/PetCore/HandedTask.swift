import Foundation

/// 你交代给她、她在后台办的一件事，界面上要看的那部分。真正的记录在共用核心那边。
public struct HandedTask: Equatable, Identifiable, Sendable {
    public enum State: String, Sendable {
        case queued, running, waiting, failed
        /// 别的角色手上的，换回她再接着办
        case away
    }

    /// 办到一半要你点头的一步
    public struct Ask: Equatable, Sendable {
        public let id: String
        public let question: ToolQuestion
        /// 上次正好断在这一步，说不准做没做成
        public let isAgain: Bool

        public init(id: String, question: ToolQuestion, isAgain: Bool = false) { (self.id, self.question, self.isAgain) = (id, question, isAgain) }
    }

    /// 办完了，或者没办成
    public struct Report: Equatable, Sendable {
        public let title: String
        public let brief: String
        public let isDone: Bool
        public let text: String
        /// 做过的每一步，一步一行
        public let steps: [String]
        /// 办的时候碰过外面来的内容，这段话可能是在复述它
        public let isTainted: Bool

        public init?(_ value: JSONValue) {
            guard let title = value["title"]?.text, let isDone = value["isDone"]?.flag, let text = value["text"]?.text else { return nil }
            (self.title, self.isDone, self.text) = (title, isDone, text)
            (brief, isTainted) = (value["brief"]?.text ?? "", value["isTainted"]?.flag ?? true)
            steps = (value["steps"]?.list ?? []).map { ($0["isError"]?.flag == true ? "✗ " : "✓ ") + ($0["label"]?.text ?? "") }
        }
    }

    public let id: String
    public let title: String
    public let state: State
    /// 用了多少次工具
    public let steps: Int
    /// 这会儿正在做什么
    public let activity: String?
    public let ask: Ask?
    /// 没办成的原因
    public let problem: String?
    /// 到点等你点头的定时：冒泡时说这句，点一下气泡就算点头
    public let say: String?
    /// 原来归别的角色的，点气泡不算点头，要看过卡片
    public let needsCard: Bool

    public init(id: String, title: String, state: State, steps: Int = 0, activity: String? = nil, ask: Ask? = nil, problem: String? = nil, say: String? = nil, needsCard: Bool = false) {
        self.needsCard = needsCard
        (self.id, self.title, self.state, self.steps, self.activity, self.ask, self.problem, self.say) = (id, title, state, steps, activity, ask, problem, say)
    }

    public init?(_ value: JSONValue) {
        guard let id = value["id"]?.text, let title = value["title"]?.text, let state = value["state"]?.text.flatMap(State.init) else { return nil }
        let ask = value["ask"].flatMap { ask in ask["id"]?.text.flatMap { id in ToolQuestion(ask).map { Ask(id: id, question: $0, isAgain: ask["isAgain"]?.flag == true) } } }
        self.init(id: id, title: title, state: state, steps: value["steps"]?.whole ?? 0, activity: value["activity"]?.text, ask: ask, problem: value["text"]?.text, say: value["say"]?.text, needsCard: value["needsCard"]?.flag == true)
    }
}

/// 卡片内容在两边之间来回传：你点头时看到的是哪张，动手前要对得上。
extension ToolQuestion {
    public var json: JSONValue {
        .object(["title": .string(title), "detail": .string(detail), "to": to.map(JSONValue.string) ?? .null, "canAlways": .bool(canAlways), "mark": mark.map(JSONValue.string) ?? .null])
    }

    /// 你点头时看到的就是这一张
    public func isSame(as other: ToolQuestion) -> Bool { (title, detail, to, mark) == (other.title, other.detail, other.to, other.mark) }

    public init?(_ value: JSONValue) {
        guard let title = value["title"]?.text, let detail = value["detail"]?.text else { return nil }
        self.init(title: title, detail: detail, to: value["to"]?.text, canAlways: value["canAlways"]?.flag == true, mark: value["mark"]?.text, look: Look(value))
    }
}

extension ToolDefinition {
    /// 从 MCP 的写法读回来
    public init?(_ value: JSONValue) {
        guard let name = value["name"]?.text, let schema = value["inputSchema"] else { return nil }
        self.init(name: name, summary: value["description"]?.text ?? "", schema: schema)
    }
}
