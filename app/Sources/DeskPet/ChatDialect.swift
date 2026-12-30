import Foundation
import PetCore

/// 不同命令行工具的说话方式；进程的启停、超时、收发由 `ChatEngine` 统一管。
@MainActor
protocol ChatDialect: AnyObject {
    var arguments: [String] { get }
    /// 进程启动后先发的内容
    func opening() -> [Data]
    func asking(_ text: String, jpeg: Data?) throws -> [Data]
    func reading(_ line: Data) -> ChatStep
}

@MainActor
final class ClaudeDialect: ChatDialect {
    let arguments: [String]

    /// `toolCommand` 是桌宠自己的工具通道的启动命令；nil 表示这次不给工具
    init(model: String, systemPrompt: String, toolCommand: [String]?) throws {
        arguments = try ClaudeStream.arguments(model: model.isEmpty ? "sonnet" : model, systemPrompt: systemPrompt, toolCommand: toolCommand)
    }

    func opening() -> [Data] { [] }
    func asking(_ text: String, jpeg: Data?) throws -> [Data] { [try ClaudeStream.encodeUserMessage(text, jpeg: jpeg)] }
    func reading(_ line: Data) -> ChatStep { ChatStep(events: ClaudeStream.parse(line).map { [$0] } ?? []) }
}

@MainActor
final class CodexDialect: ChatDialect {
    let arguments = CodexSession.arguments
    private var session: CodexSession

    init(session: CodexSession) { self.session = session }

    func opening() -> [Data] { session.opening() }
    func asking(_ text: String, jpeg: Data?) throws -> [Data] { session.asking(text, jpeg: jpeg) }
    func reading(_ line: Data) -> ChatStep { session.reading(line) }
}
