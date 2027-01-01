import Foundation
import PetCore

/// 用你自己的 OpenAI 兼容接口聊天。对话只留在内存里，闲置或聊久了重新开始，只带最近的记录。
@MainActor
final class APIEngine: ChatBackend {
    private static let replyTimeout: TimeInterval = 90
    private static let idleReset: TimeInterval = 600
    private static let turnsPerConversation = 30
    /// 一句话里最多来回用几轮工具，防止绕圈烧钱。外接的工具常要先搜、再翻、再查
    private static let maxRounds = 10
    private static let maxErrorBytes = 4096

    var onEvent: ((StreamEvent) -> Void)?
    /// 接口不收外接工具的写法，这段对话先不带它们
    var onRefused: (() -> Void)?
    /// 每次请求说一声用了多少 token
    var onUsage: ((UsageBook.Record) -> Void)?

    private let brain: BrainConfig
    private let tools: ToolHost?
    /// 这段对话开始时她能用的
    private var offered: [ToolDefinition] = []
    /// 自检时可以换掉，不碰钥匙串
    private let readKey: (URL) throws -> String?
    private var messages: [[String: Any]] = []
    private var turns = 0
    /// 有的接口不认「顺便报用量」这一项，就不再带
    private var asksUsage = true
    private var lastUsed = Date.distantPast
    private var key: String?
    private var reply: Task<Void, Never>?

    init(brain: BrainConfig, tools: ToolHost? = nil, readKey: @escaping (URL) throws -> String? = { try KeyVault.read(APIChat.origin(of: $0)) }) {
        self.brain = brain
        self.tools = tools
        self.readKey = readKey
    }

    func warmUp(systemPrompt: () -> String) throws {}
    func keepAlive() {}

    func shutdown() {
        reply?.cancel()
        reply = nil
        messages = []
        turns = 0
        key = nil
    }

    func send(_ text: String, jpeg: Data?, systemPrompt: () -> String) throws {
        let base = try APIChat.base(brain.baseURL)
        guard !brain.model.isEmpty else { throw APIChat.Failure(L("还没填模型名，在设置里填一下")) }
        // 重新开始会丢掉缓存的密钥，所以要放在取密钥之前
        if turns >= Self.turnsPerConversation || Date().timeIntervalSince(lastUsed) > Self.idleReset { shutdown() }
        if key == nil { key = try readKey(base) }
        guard key != nil || APIChat.isLocal(base) else { throw APIChat.Failure(L("还没填这个接口的密钥，在设置里填一下")) }
        if messages.isEmpty {
            messages = [["role": "system", "content": systemPrompt()]]
            offered = tools?.definitions() ?? []
        }
        messages.append(APIChat.userMessage(text, jpeg: jpeg))
        turns += 1
        lastUsed = Date()
        let ticket = tools?.session
        reply = Task { [weak self] in await self?.converse(base: base, ticket: ticket) }
    }

    private func converse(base: URL, ticket: UUID?) async {
        do {
            for _ in 0..<Self.maxRounds {
                let answer = try await askWithTools(base: base)
                guard !Task.isCancelled else { return }
                messages.append(answer.message)
                guard !answer.toolRequests.isEmpty, let tools, let ticket else {
                    onEvent?(answer.text.isEmpty ? .failed(L("没有收到回复")) : .finished(answer.text))
                    return
                }
                for request in answer.toolRequests {
                    let outcome = await tools.run(name: request.name, arguments: request.values, session: ticket)
                    guard !Task.isCancelled else { return }
                    messages.append(APIReply.toolResult(outcome.text, for: request))
                }
            }
            onEvent?(.failed(L("来回试了好几次都没做成，先停下了")))
        } catch {
            guard !Task.isCancelled else { return }
            onEvent?(.failed(APIChat.hiding(key, in: Self.explain(error))))
        }
    }

    /// 对方报错里提到了工具
    private struct Refused: Error { let reason: String }

    /// 可能是哪个外接工具的写法它不认，先去掉外接的再试一次。
    private func askWithTools(base: URL) async throws -> APIReply {
        do { return try await ask(base: base) } catch let error as Refused {
            guard offered.contains(where: \.isOutside) else { throw APIChat.Failure(error.reason) }
            offered = offered.filter { !$0.isOutside }
            onRefused?()
            do { return try await ask(base: base) } catch let error as Refused { throw APIChat.Failure(error.reason) }
        }
    }

    private func ask(base: URL) async throws -> APIReply {
        var request = Self.request(base.appending(path: "chat/completions"), key: key)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try APIChat.body(model: brain.model, messages: messages, tools: offered, asksUsage: asksUsage)
        let (bytes, response) = try await Self.network.bytes(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            var body = Data()
            for try await byte in bytes.prefix(Self.maxErrorBytes) { body.append(byte) }
            let reason = APIChat.reason(status: status, body: body)
            if !(asksUsage && APIChat.isAboutUsage(status: status, body: body)), !offered.isEmpty, APIChat.isAboutTools(status: status, body: body) { throw Refused(reason: reason) }
            // 去掉「顺便报用量」再试一次：能聊要紧。还是不行，就不是它的错
            if asksUsage, [400, 422].contains(status) {
                asksUsage = false
                do { return try await ask(base: base) } catch {
                    asksUsage = true
                    throw error
                }
            }
            throw APIChat.Failure(reason)
        }
        onEvent?(.began)
        var reply = APIReply()
        defer { onUsage?(UsageBook.Record(service: APIChat.host(of: base), model: brain.model, count: reply.usage)) }
        for try await line in bytes.lines {
            let step = reply.reading(line)
            reply = step.reply
            if let failure = reply.failure { throw APIChat.Failure(failure) }
            if let delta = step.delta, !Task.isCancelled { onEvent?(.delta(delta)) }
        }
        return reply
    }

    // MARK: 设置窗口用

    static func models(at base: URL, key: String?) async throws -> [String] {
        let (body, response) = try await network.data(for: request(base.appending(path: "models"), key: key))
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw APIChat.Failure(APIChat.hiding(key, in: APIChat.reason(status: status, body: body))) }
        return try APIChat.models(from: body)
    }

    static func explain(_ error: any Error) -> String {
        switch (error as? URLError)?.code {
        case .timedOut: L("对方太久没回应")
        case .cannotConnectToHost, .cannotFindHost, .notConnectedToInternet, .networkConnectionLost: L("连不上这个接口，检查一下网络和地址")
        default: error.localizedDescription
        }
    }

    private static func request(_ url: URL, key: String?) -> URLRequest {
        var request = URLRequest(url: url, timeoutInterval: replyTimeout)
        if let key { request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        return request
    }

    /// 不留缓存和 Cookie；不跟随跳转，免得密钥被带到别的地方。
    private static let network = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest) async -> URLRequest? { nil }
    }
}
