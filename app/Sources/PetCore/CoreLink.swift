import Foundation

/// 共用核心放在哪、怎么启动。
public struct CoreOrder: Sendable {
    /// 协议版本，和 `core/src/main.js` 里的 `PROTOCOL` 一致
    public static let version = 3
    private static let passed: Set<String> = ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG"]

    let node: String
    let script: String
    /// 它从这个空文件夹启动
    let folder: URL
    let environment: [String: String]
    let running = RunningPrograms()

    public init(node: String, script: String, folder: URL, environment: [String: String] = ProcessInfo.processInfo.environment) {
        (self.node, self.script, self.folder) = (node, script, folder)
        // 别的环境变量里可能有密钥，也可能有 NODE_OPTIONS 这类会改它行为的，都不给。钥匙串里信任的证书它也认，和 App 自己联网时一样
        self.environment = environment.filter { Self.passed.contains($0.key) }.merging(["PATH": "/usr/bin:/bin", "NODE_USE_SYSTEM_CA": "1"]) { $1 }
    }

    /// App 里带着核心才有；没带就照旧，什么都不启动
    public static func bundled(in app: Bundle, folder: URL) -> CoreOrder? {
        let node = app.bundleURL.appending(path: "Contents/Helpers/node").path
        guard let script = app.url(forResource: "main", withExtension: "js", subdirectory: "Core/src")?.path, FileManager.default.isExecutableFile(atPath: node) else { return nil }
        return CoreOrder(node: node, script: script, folder: folder)
    }
}

/// 和核心说话要的几样东西，都由桌宠给。
public struct CoreTalk: Sendable {
    /// 每次起来先告诉它的：东西记在哪、用哪种语言
    let greeting: @Sendable () async -> [String: JSONValue]
    /// 起来了，带着它的自我介绍；倒了是 nil
    let onTurn: @Sendable (JSONValue?) async -> Void
    /// 它反过来问的事
    let answer: @Sendable (_ method: String, _ params: JSONValue) async throws -> JSONValue

    public init(greeting: @escaping @Sendable () async -> [String: JSONValue], onTurn: @escaping @Sendable (JSONValue?) async -> Void = { _ in }, answer: @escaping @Sendable (String, JSONValue) async throws -> JSONValue = { method, _ in throw LinkError(.refused, "没有「\(method)」") }) {
        (self.greeting, self.onTurn, self.answer) = (greeting, onTurn, answer)
    }
}

/// 连上的一个核心进程：一行一条 JSON-RPC，走它的输入输出。
actor CoreLink {
    /// 它的进程号
    nonisolated let pid: Int
    /// 它的自我介绍
    nonisolated let hello: JSONValue
    private nonisolated let wire: ProgramWire
    private nonisolated let patience: Duration
    private var count = 1

    nonisolated var isOpen: Bool { wire.isOpen }

    private init(pid: Int, hello: JSONValue, wire: ProgramWire, patience: Duration) { (self.pid, self.hello, self.wire, self.patience) = (pid, hello, wire, patience) }

    /// 启动并确认两边说法一致。`onClose` 在它退出时叫一次
    static func open(_ order: CoreOrder, _ talk: CoreTalk, patience: Duration, onClose: @escaping @Sendable () -> Void) async throws -> CoreLink {
        let wire = try ProgramWire(path: order.node, arguments: [order.script], folder: order.folder, environment: order.environment, running: order.running, onClose: onClose, answer: talk.answer)
        do {
            let hello = try await wire.ask(OutsideTalk.request("hello", id: 1, params: talk.greeting(), isModern: false), timeout: patience)
            guard hello["protocol"]?.whole == CoreOrder.version, let pid = hello["pid"]?.whole else { throw LinkError(.refused, "说法对不上") }
            return CoreLink(pid: pid, hello: hello, wire: wire, patience: patience)
        } catch {
            wire.close()
            throw error
        }
    }

    /// 要它办的都是马上就能答的，办得久的它会先答应再慢慢办
    @discardableResult
    func ask(_ method: String, _ params: [String: JSONValue] = [:], patience: Duration? = nil) async throws -> JSONValue {
        count += 1
        return try await wire.ask(OutsideTalk.request(method, id: count, params: params, isModern: false), timeout: patience ?? self.patience)
    }

    nonisolated func close() { wire.close() }
}
