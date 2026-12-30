import Foundation

/// 模型想用一个工具；参数保留成 JSON，交给 `ToolCall` 校验。
public struct RemoteToolCall: Equatable, Sendable {
    /// 对方请求的编号，回复时原样带回
    public let id: Data
    public let name: String
    public let arguments: Data

    public var values: [String: Any] { (try? JSONSerialization.jsonObject(with: arguments) as? [String: Any]) ?? [:] }
}

/// 处理完一条消息后要做的事：给界面的事件、要写回去的数据、要执行的工具。
public struct ChatStep: Equatable, Sendable {
    public var events: [StreamEvent] = []
    public var replies: [Data] = []
    public var toolCall: RemoteToolCall?
    /// 不安全或谈不拢，必须关掉这个进程
    public var mustStop = false

    public init(events: [StreamEvent] = [], replies: [Data] = [], toolCall: RemoteToolCall? = nil, mustStop: Bool = false) {
        (self.events, self.replies, self.toolCall, self.mustStop) = (events, replies, toolCall, mustStop)
    }

    static func refuse(_ reason: String) -> ChatStep { ChatStep(events: [.failed(reason)], mustStop: true) }
}
