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
        case allowed, always, declined, noResponse
    }

    private static let answerTimeout: Duration = .seconds(60)
    /// 外面的工具可能要等很久，隔一会儿报一声还在忙，免得被当成卡住
    private static let beat: Duration = .seconds(20)

    /// 状态变化：正在做什么，做完传 nil
    var onActivity: ((String?) -> Void)?
    /// 要不要显示确认卡片，处理完传 nil
    var onAsk: ((ToolAsk?) -> Void)?
    /// 提醒、记忆和惦记的事由控制器处理，返回 nil 表示不归它管
    var handleLocally: ((ToolCall) throws -> String?)?
    /// 平时不用问、眼下要多问一句的事，例如刚看过别人给的文件
    var extraQuestion: ((ToolCall) -> ToolQuestion?)?
    /// 她眼下能用的全部工具
    var definitions: () -> [ToolDefinition] = { ToolCatalog.definitions }
    /// 办完了告诉谁；`isCurrent` 是这段聊天还在不在
    typealias Report = (AbilityJob.Outcome, _ isCurrent: Bool) -> Void
    /// 外接的工具和翻做法：认得就给出办法，不认得返回 nil
    var jobFor: ((_ name: String, _ arguments: JSONValue) throws -> (job: AbilityJob, report: Report)?)?

    private(set) var session = UUID()
    /// 这段聊天里用自带工具带回过外面的内容
    private(set) var hasBroughtOutside = false
    private let runner: any ToolRunning
    private var waiting: (ask: ToolAsk, continuation: CheckedContinuation<Answer, Never>)?
    /// 正在外面办的，聊天中断时喊停
    private var running: [UUID: Task<AbilityJob.Outcome, any Error>] = [:]
    /// 前一张卡片还没答，后面的排队
    private var queue: [CheckedContinuation<Void, Never>] = []
    /// 换下一张之前隔一会儿，免得连点两下把没看过的也同意了
    private static let pause: Duration = .milliseconds(500)

    init(runner: any ToolRunning) { self.runner = runner }

    func respond(to line: Data, session ticket: UUID) async -> Data? {
        guard ticket == session, let (id, request) = MCPMessage.parse(line) else { return nil }
        switch request {
        case let .initialize(version): return MCPMessage.welcome(id: id, version: version)
        case .listTools: return MCPMessage.tools(id: id, definitions())
        case .ping: return MCPMessage.pong(id: id)
        case let .unknown(method): return MCPMessage.unsupported(id: id, method: method)
        case let .call(name, arguments):
            let outcome = await run(name: name, arguments: arguments, session: ticket)
            return MCPMessage.outcome(id: id, text: outcome.text, isError: outcome.isError)
        }
    }

    func run(name: String, arguments: [String: Any], session ticket: UUID) async -> (text: String, isError: Bool) {
        do {
            if let (job, report) = try jobFor?(name, JSONValue(any: arguments)) {
                let outcome = try await perform(job, ticket)
                report(outcome, ticket == session)
                return (outcome.text, outcome.isError)
            }
            // 只在后台办事时有的，聊天里不认
            guard ToolCatalog.names.contains(name) else { throw ToolError("没有「\(name)」这个工具") }
            return (try await perform(ToolCall(name: name, arguments: arguments), ticket), false)
        } catch {
            return ("没做成：\(error.localizedDescription)", true)
        }
    }

    private func perform(_ job: AbilityJob, _ ticket: UUID) async throws -> AbilityJob.Outcome {
        if let question = job.question, try await agreed(question, ticket) == .always { try job.always() }
        guard ticket == session else { throw ToolError("聊天已中断") }
        let id = UUID()
        let work = Task { try await job.run() }
        running[id] = work
        let beating = Task { [weak self] in
            while !Task.isCancelled {
                self?.onActivity?(job.activity)
                try await Task.sleep(for: Self.beat)
            }
        }
        defer {
            beating.cancel()
            running[id] = nil
            // 聊天已经换了一段，别把新的那句“正在做什么”抹掉
            if ticket == session { onActivity?(nil) }
        }
        return try await work.value
    }

    private func perform(_ call: ToolCall, _ ticket: UUID) async throws -> String {
        defer { if ticket == session { onActivity?(nil) } }
        if let question = call.question ?? extraQuestion?(call) { _ = try await agreed(question, ticket) }
        guard ticket == session else { throw ToolError("聊天已中断") }
        if call.bringsOutside { hasBroughtOutside = true }
        onActivity?(call.activity)
        if let result = try handleLocally?(call) { return result }
        return try await runner.run(call)
    }

    /// 你点了头才往下走，没点头就抛错。
    private func agreed(_ question: ToolQuestion, _ ticket: UUID) async throws -> Answer {
        let answer = await ask(question, ticket)
        switch answer {
        case .allowed, .always: return answer
        case .declined: throw ToolError("对方点了“不用”，别再试")
        case .noResponse: throw ToolError("卡片弹出后一分钟没人点，可能走开了")
        }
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
            waiting = (ask, continuation)
            onAsk?(ask)
        }
    }

    /// `isAlways` 只有卡片上真有「以后都行」时才算数。
    func answer(_ isAllowed: Bool, to id: UUID, isAlways: Bool = false) {
        let canAlways = waiting?.ask.question.canAlways == true
        finish(!isAllowed ? .declined : isAlways && canAlways ? .always : .allowed, for: id)
    }

    /// 聊天中断时调用：没回答的卡片撤掉，排队的请求作废，正在外面办的喊停。
    func endSession() {
        session = UUID()
        hasBroughtOutside = false
        running.values.forEach { $0.cancel() }
        finish(.noResponse)
    }

    /// `id` 不匹配说明是过期的卡片，忽略。
    private func finish(_ answer: Answer, for id: UUID? = nil) {
        guard let current = waiting, id == nil || id == current.ask.id else { return }
        waiting = nil
        onAsk?(nil)
        current.continuation.resume(returning: answer)
        callNext()
    }

    private func callNext() { if !queue.isEmpty { queue.removeFirst().resume() } }
}
