import Foundation
import PetCore

/// 需要你点头的一件事。
struct ToolAsk: Equatable, Identifiable {
    let id: UUID
    let question: ToolQuestion
}

/// 接收模型的工具请求：校验参数、该问的先问你、再交给执行层。
@MainActor
final class ToolHost {
    private enum Answer {
        case allowed, declined, noResponse
    }

    private static let answerTimeout: Duration = .seconds(60)

    /// 状态变化：正在做什么，做完传 nil
    var onActivity: ((String?) -> Void)?
    /// 要不要显示确认卡片，处理完传 nil
    var onAsk: ((ToolAsk?) -> Void)?
    /// 提醒、记忆和惦记的事由控制器处理，返回 nil 表示不归它管
    var handleLocally: ((ToolCall) throws -> String?)?
    /// 平时不用问、眼下要多问一句的事，例如刚看过别人给的文件
    var extraQuestion: ((ToolCall) -> ToolQuestion?)?

    private(set) var session = UUID()
    private let runner: any ToolRunning
    private var waiting: (id: UUID, continuation: CheckedContinuation<Answer, Never>)?
    /// 前一张卡片还没答，后面的排队
    private var queue: [CheckedContinuation<Void, Never>] = []
    /// 换下一张之前隔一会儿，免得连点两下把没看过的也同意了
    private static let pause: Duration = .milliseconds(500)

    init(runner: any ToolRunning) { self.runner = runner }

    func respond(to line: Data, session ticket: UUID) async -> Data? {
        guard ticket == session, let (id, request) = MCPMessage.parse(line) else { return nil }
        switch request {
        case let .initialize(version): return MCPMessage.welcome(id: id, version: version)
        case .listTools: return MCPMessage.tools(id: id)
        case .ping: return MCPMessage.pong(id: id)
        case let .unknown(method): return MCPMessage.unsupported(id: id, method: method)
        case let .call(name, arguments):
            let outcome = await run(name: name, arguments: arguments, session: ticket)
            return MCPMessage.outcome(id: id, text: outcome.text, isError: outcome.isError)
        }
    }

    func run(name: String, arguments: [String: Any], session ticket: UUID) async -> (text: String, isError: Bool) {
        do { return (try await perform(ToolCall(name: name, arguments: arguments), ticket), false) } catch {
            return ("没做成：\(error.localizedDescription)", true)
        }
    }

    private func perform(_ call: ToolCall, _ ticket: UUID) async throws -> String {
        defer { onActivity?(nil) }
        if let question = call.question ?? extraQuestion?(call) {
            switch await ask(question, ticket) {
            case .allowed: break
            case .declined: throw ToolError("对方点了“不用”，别再试")
            case .noResponse: throw ToolError("卡片弹出后一分钟没人点，可能走开了")
            }
        }
        guard ticket == session else { throw ToolError("聊天已中断") }
        onActivity?(call.activity)
        if let result = try handleLocally?(call) { return result }
        return try await runner.run(call)
    }

    private func ask(_ question: ToolQuestion, _ ticket: UUID) async -> Answer {
        while waiting != nil {
            await withCheckedContinuation { queue.append($0) }
            try? await Task.sleep(for: Self.pause)
        }
        guard ticket == session else {
            callNext()
            return .noResponse
        }
        let ask = ToolAsk(id: UUID(), question: question)
        let timeout = Task { [weak self] in
            try await Task.sleep(for: Self.answerTimeout)
            self?.finish(.noResponse, for: ask.id)
        }
        defer { timeout.cancel() }
        return await withCheckedContinuation { continuation in
            waiting = (ask.id, continuation)
            onAsk?(ask)
        }
    }

    func answer(_ isAllowed: Bool, to id: UUID) { finish(isAllowed ? .allowed : .declined, for: id) }

    /// 聊天中断时调用：没回答的卡片撤掉，排队的请求作废。
    func endSession() {
        session = UUID()
        finish(.noResponse)
    }

    /// `id` 不匹配说明是过期的卡片，忽略。
    private func finish(_ answer: Answer, for id: UUID? = nil) {
        guard let current = waiting, id == nil || id == current.id else { return }
        waiting = nil
        onAsk?(nil)
        current.continuation.resume(returning: answer)
        callNext()
    }

    private func callNext() { if !queue.isEmpty { queue.removeFirst().resume() } }
}
