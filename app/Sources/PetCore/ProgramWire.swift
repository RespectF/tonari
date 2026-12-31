import Foundation
import Synchronization

/// 这会儿开着的本机程序，记的是进程组。退出桌宠时靠它一个不落地停掉，正在连的也算。
public final class RunningPrograms: Sendable {
    private let groups = Mutex<Set<pid_t>>([])

    fileprivate func add(_ group: pid_t) { groups.withLock { _ = $0.insert(group) } }
    fileprivate func remove(_ group: pid_t) { groups.withLock { _ = $0.remove(group) } }

    /// 先请它们退出，最多等 0.3 秒，还在的强制停。
    func stopAll() {
        let all = groups.withLock { $0 }
        all.forEach { kill(-$0, SIGTERM) }
        for _ in 0..<15 where all.contains(where: { kill(-$0, 0) == 0 }) { usleep(20_000) }
        all.forEach { kill(-$0, SIGKILL) }
    }
}

/// 在这台电脑上运行的 MCP 服务：一行一条消息，走它的输入输出。
actor ProgramWire: ServerWire {
    private struct Waiting {
        let continuation: CheckedContinuation<JSONValue, any Error>
        let method: String
        let timeout: Duration
        let since = ContinuousClock.now
        var clock: Task<Void, Never>?
    }

    /// 它一直说“还在办”的话，最多等这么久
    private static let longest: Duration = .seconds(300)
    private static let grace: Duration = .seconds(1)
    private static let maxSaid = 2000

    private let process = Process()
    private let input: FileHandle
    /// 写管道可能要等对方读，放到后台
    private let writer = DispatchQueue(label: "desk-pet.outside-input")
    /// 它叫起来的程序都在这一组里，一起停。Foundation 启动的程序自己就是组长
    private nonisolated let group: pid_t
    private nonisolated let running: RunningPrograms
    private nonisolated let onClose: @Sendable () -> Void
    private nonisolated let answer: Answer?
    private nonisolated let open = Mutex(true)
    private nonisolated let said = Mutex("")
    private var waiting: [Int: Waiting] = [:]
    private var notices: Task<Void, Never>?

    /// 对方反过来问的事怎么答：名字、参数 → 结果。对方只是说一声的也会叫到，结果不会回过去
    typealias Answer = @Sendable (_ method: String, _ params: JSONValue) async throws -> JSONValue

    nonisolated var isOpen: Bool { open.withLock { $0 } }

    /// `onClose` 在它退出、或我们停掉它的时候叫一次；`answer` 只给自己的核心，外接的服务反过来问什么都不做
    init(path: String, arguments: [String], folder: URL, environment: [String: String], running: RunningPrograms, onClose: @escaping @Sendable () -> Void = {}, answer: Answer? = nil) throws {
        let (stdin, stdout, stderr) = (Pipe(), Pipe(), Pipe())
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = arguments
        process.currentDirectoryURL = folder
        process.environment = environment
        (process.standardInput, process.standardOutput, process.standardError) = (stdin, stdout, stderr)
        // 对方先退出时写管道会触发 SIGPIPE，忽略后改为抛错
        signal(SIGPIPE, SIG_IGN)
        do { try process.run() } catch { throw LinkError(.crashed, error.localizedDescription) }
        // 我们这边不留读端，否则对方退出后写入会一直等下去
        try? stdin.fileHandleForReading.close()
        input = stdin.fileHandleForWriting
        group = process.processIdentifier
        (self.running, self.onClose, self.answer) = (running, onClose, answer)
        running.add(group)

        let (stream, continuation) = AsyncStream.makeStream(of: Data.self)
        stdout.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            guard data.isEmpty else { return _ = continuation.yield(data) }
            handle.readabilityHandler = nil
            continuation.finish()
        }
        stderr.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil }
            self?.said.withLock { $0 = String(($0 + String(decoding: data, as: UTF8.self)).suffix(Self.maxSaid)) }
        }
        Task { [weak self] in
            var splitter = LineSplitter()
            for await chunk in stream {
                let step = splitter.feeding(chunk)
                splitter = step.splitter
                for line in step.lines { await self?.take(line) }
                if splitter.waiting > maxWireBytes { break }
            }
            // 它为什么退出写在另一条管道里，等它到
            try? await Task.sleep(for: .milliseconds(100))
            self?.close()
        }
    }

    // MARK: 说

    func ask(_ request: OutsideTalk.Request, timeout: Duration) async throws -> JSONValue {
        guard isOpen else { throw ended }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                guard !Task.isCancelled else { return continuation.resume(throwing: CancellationError()) }
                waiting[request.id] = Waiting(continuation: continuation, method: request.method, timeout: timeout)
                startClock(request.id)
                write(request.body)
            }
        } onCancel: { Task { await self.giveUp(request.id, CancellationError()) } }
    }

    func tell(_ note: JSONValue) { write(note) }
    nonisolated func settle(on version: String) {}

    private func write(_ message: JSONValue) {
        let line = Data((message.encoded() + "\n").utf8)
        writer.async { [input] in try? input.write(contentsOf: line) }
    }

    private func startClock(_ id: Int) {
        guard let timeout = waiting[id]?.timeout else { return }
        waiting[id]?.clock?.cancel()
        waiting[id]?.clock = Task { [weak self] in
            guard (try? await Task.sleep(for: timeout)) != nil else { return }
            await self?.giveUp(id, LinkError(.slow))
        }
    }

    /// 不等了。正在办的事告诉它一声，别白忙
    private func giveUp(_ id: Int, _ error: any Error) {
        guard let method = finish(id, with: .failure(error)), method == "tools/call" else { return }
        write(OutsideTalk.note("notifications/cancelled", params: ["requestId": .integer(id)]))
    }

    @discardableResult
    private func finish(_ id: Int, with result: Result<JSONValue, any Error>) -> String? {
        guard let entry = waiting.removeValue(forKey: id) else { return nil }
        entry.clock?.cancel()
        entry.continuation.resume(with: result)
        return entry.method
    }

    // MARK: 听

    private func take(_ line: Data) {
        if let answer, let asked = try? JSONValue(parsing: line), let method = asked["method"]?.text { return reply(to: asked, method, by: answer) }
        switch OutsideTalk.read(line) {
        case let .answer(id, result): finish(id, with: .success(result))
        case let .refusal(id, refusal): finish(id, with: .failure(LinkError(.refused, refusal.message)))
        case let .asking(id, method): write(OutsideTalk.reply(to: id, method: method))
        case let .progress(id): if let since = waiting[id]?.since, since.duration(to: .now) < Self.longest { startClock(id) }
        case .notice, nil: break
        }
    }

    /// 说一声的要按先后办，问的各办各的：有的要等你点头、等工具，不能挡住后面
    private func reply(to asked: JSONValue, _ method: String, by answer: @escaping Answer) {
        let params = asked["params"] ?? .object([:])
        guard let id = asked["id"] else {
            let before = notices
            return notices = Task {
                await before?.value
                _ = try? await answer(method, params)
            }
        }
        Task {
            let content: [String: JSONValue]
            do { content = ["result": try await answer(method, params)] } catch { content = ["error": .object(["code": .integer(-32000), "message": .string(error.localizedDescription)])] }
            write(.object(["jsonrpc": .string("2.0"), "id": id].merging(content) { $1 }))
        }
    }

    private nonisolated var ended: LinkError { LinkError(.crashed, said.withLock { $0 }) }

    // MARK: 停

    /// 先请它自己退出，一秒后还在就连同它叫起来的程序一起停。
    nonisolated func close() {
        let wasOpen = open.withLock { isOpen in defer { isOpen = false }; return isOpen }
        // 还在等回答的，不管是谁先停的都别再等了
        Task { await failAll() }
        guard wasOpen else { return }
        onClose()
        writer.async { [input] in try? input.close() }
        Task { [group, running] in
            for (wait, signal) in [(Self.grace, SIGTERM), (.seconds(2), SIGKILL)] {
                try? await Task.sleep(for: wait)
                kill(-group, signal)
            }
            running.remove(group)
        }
    }

    private func failAll() { waiting.keys.forEach { finish($0, with: .failure(ended)) } }
}
