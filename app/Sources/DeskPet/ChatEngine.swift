import Foundation
import PetCore

/// 管理后台那个只会聊天的命令行进程（claude 或 codex）：第一句话时启动，闲置一会儿自动关掉。
@MainActor
final class ChatEngine: ChatBackend {
    enum Failure: LocalizedError {
        case notFound(String), timedOut, exited(String)

        var errorDescription: String? {
            switch self {
            case let .notFound(command): "没找到 \(command) 命令。装好后再试，或在设置里填它的位置。"
            case .timedOut: "想太久了，没接上话。再说一次？"
            case let .exited(detail): detail.isEmpty ? "聊天进程意外退出了，再说一次试试。" : "聊天进程退出了：\(detail)"
            }
        }
    }

    private enum Output: Sendable { case out(Data), err(Data), end }

    private static let replyTimeout: Duration = .seconds(90)
    private static let idleShutdown: Duration = .seconds(600)
    /// 聊够这么多轮就换新进程，只带最近的记录，避免上下文越滚越贵。
    private static let turnsPerProcess = 30

    var onEvent: ((StreamEvent) -> Void)?

    private let brain: BrainConfig
    private let tools: ToolHost?
    private var dialect: (any ChatDialect)?
    private let workingDirectory: URL
    /// 截图有几百 KB，写管道可能要等对方读，放到后台免得卡住界面
    private let writer = DispatchQueue(label: "desk-pet.chat-input")
    private var process: Process?
    private var input: FileHandle?
    private var reader: Task<Void, Never>?
    private var timer: Task<Void, Never>?
    private var turns = 0
    private var isAwaitingReply = false

    private let toolSocket: URL
    private let plugins: URL

    /// `tools` 为 nil 表示这次不给工具
    init(brain: BrainConfig, paths: PetPaths, tools: ToolHost?) {
        self.brain = brain
        self.tools = tools
        workingDirectory = paths.chatHome
        toolSocket = paths.toolSocket
        plugins = paths.chatPlugins
    }

    func keepAlive() { if isAwaitingReply { startReplyTimer() } }

    func warmUp(systemPrompt: () -> String) throws {
        guard !isAwaitingReply else { return }
        if turns >= Self.turnsPerProcess { shutdown() }
        guard process?.isRunning != true else { return }
        try launch(systemPrompt: systemPrompt())
        schedule(after: Self.idleShutdown) { $0.shutdown() }
    }

    func send(_ text: String, jpeg: Data?, systemPrompt: () -> String) throws {
        try warmUp(systemPrompt: systemPrompt)
        guard let dialect else { throw Failure.exited("") }
        try dialect.asking(text, jpeg: jpeg).forEach(write)
        turns += 1
        isAwaitingReply = true
        startReplyTimer()
    }

    private func write(_ message: Data) {
        guard let input, let process else { return }
        writer.async { [weak self] in
            do { try input.write(contentsOf: message) } catch {
                Task { @MainActor in self?.writeFailed(to: process) }
            }
        }
    }

    private func startReplyTimer() {
        schedule(after: Self.replyTimeout) { engine in
            engine.shutdown()
            engine.onEvent?(.failed(Failure.timedOut.localizedDescription))
        }
    }

    /// 对方已退出时，通常由 `consume` 读到结尾并给出原因；这里等一下，兜底报错。
    private func writeFailed(to target: Process) {
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(1))
            guard let self, process === target, isAwaitingReply else { return }
            shutdown()
            onEvent?(.failed(Failure.exited("").localizedDescription))
        }
    }

    func shutdown() {
        timer?.cancel()
        reader?.cancel()
        // 先结束进程，后台没写完的数据会立刻报错返回，再关管道
        if process?.isRunning == true { process?.terminate() }
        if let input { writer.async { try? input.close() } }
        (process, input, reader, timer, dialect) = (nil, nil, nil, nil, nil)
        turns = 0
        isAwaitingReply = false
    }

    private func makeDialect(_ systemPrompt: String) throws -> any ChatDialect {
        if brain.kind == .codex {
            return CodexDialect(session: CodexSession(model: brain.model, systemPrompt: systemPrompt, directory: workingDirectory.path, tools: tools != nil))
        }
        let toolCommand = tools == nil ? nil : Bundle.main.executablePath.map { [$0, "--mcp", toolSocket.path] }
        return try ClaudeDialect(model: brain.model, systemPrompt: systemPrompt, toolCommand: toolCommand)
    }

    private func launch(systemPrompt: String) throws {
        shutdown()
        guard let path = brain.executable else { throw Failure.notFound(brain.kind.command) }
        let dialect = try makeDialect(systemPrompt)
        let process = Process()
        let (stdin, stdout, stderr) = (Pipe(), Pipe(), Pipe())
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = dialect.arguments
        process.currentDirectoryURL = workingDirectory
        process.environment = Self.childEnvironment(program: path, plugins: plugins)
        process.standardInput = stdin
        process.standardOutput = stdout
        process.standardError = stderr

        let (stream, continuation) = AsyncStream.makeStream(of: Output.self)
        stdout.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty {
                handle.readabilityHandler = nil
                continuation.yield(.end)
                continuation.finish()
            } else {
                continuation.yield(.out(data))
            }
        }
        stderr.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil } else { continuation.yield(.err(data)) }
        }
        // 对方先退出时写管道会触发 SIGPIPE，忽略后改为抛错
        signal(SIGPIPE, SIG_IGN)
        try process.run()
        // 我们这边不留读端，否则对方退出后写入会一直等下去
        try? stdin.fileHandleForReading.close()
        self.process = process
        self.dialect = dialect
        input = stdin.fileHandleForWriting
        dialect.opening().forEach(write)
        reader = Task { [weak self] in await self?.consume(stream) }
    }

    private func consume(_ stream: AsyncStream<Output>) async {
        var splitter = LineSplitter()
        var errorTail = ""
        for await output in stream {
            if Task.isCancelled { return }
            switch output {
            case let .out(data):
                let step = splitter.feeding(data)
                splitter = step.splitter
                for line in step.lines {
                    guard let dialect else { return }
                    carryOut(dialect.reading(line))
                }
            case let .err(data):
                errorTail = String((errorTail + String(decoding: data, as: UTF8.self)).suffix(200))
            case .end:
                let wasWaiting = isAwaitingReply
                shutdown()
                let detail = errorTail.trimmingCharacters(in: .whitespacesAndNewlines)
                if wasWaiting { onEvent?(.failed(Failure.exited(detail).localizedDescription)) }
                return
            }
        }
    }

    private func carryOut(_ step: ChatStep) {
        step.replies.forEach(write)
        if let call = step.toolCall { run(call) }
        // 先停再报错，免得界面收到失败后对方还在跑
        if step.mustStop { shutdown() }
        step.events.forEach { step.mustStop ? onEvent?($0) : handle($0) }
    }

    /// 只有 codex 会从这里请求工具；claude 走单独的工具通道。
    private func run(_ call: RemoteToolCall) {
        guard let tools else { return write(CodexSession.toolReply(to: call, text: "没有工具可用", isError: true)) }
        let (ticket, target) = (tools.session, process)
        Task { [weak self] in
            let outcome = await tools.run(name: call.name, arguments: call.values, session: ticket)
            guard let self, process === target else { return }
            write(CodexSession.toolReply(to: call, text: outcome.text, isError: outcome.isError))
        }
    }

    private func handle(_ event: StreamEvent) {
        switch event {
        case .began, .delta: startReplyTimer()
        case .finished, .failed:
            isAwaitingReply = false
            schedule(after: Self.idleShutdown) { $0.shutdown() }
        }
        onEvent?(event)
    }

    private func schedule(after delay: Duration, _ action: @escaping @MainActor (ChatEngine) -> Void) {
        timer?.cancel()
        timer = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled, let self else { return }
            action(self)
        }
    }

    /// 只传必要的环境变量。`DESKPET_CHILD` 让插件 hook 忽略桌宠自己的聊天进程。
    private static func childEnvironment(program: String, plugins: URL) -> [String: String] {
        let current = ProcessInfo.processInfo.environment
        let passed = ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "CLAUDE_CONFIG_DIR", "CODEX_HOME",
                      "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"]
        let kept = current.filter { passed.contains($0.key) }
        let binDirectory = URL(fileURLWithPath: program).deletingLastPathComponent().path
        return kept.merging([
            "PATH": "\(binDirectory):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
            "DESKPET_CHILD": "1",
            "CLAUDE_CODE_PLUGIN_CACHE_DIR": plugins.path,
        ]) { $1 }
    }
}
