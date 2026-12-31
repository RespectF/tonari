import Foundation

/// 运行一个本机程序，等它结束。参数原样传过去，不经过命令行解释。
public enum Command {
    public struct Output: Equatable, Sendable {
        public let status: Int32
        public let output: String
        /// 报错的最后一段
        public let errors: String
    }

    /// 等太久，已经让它停下了
    public struct TimedOut: Error {}

    private static let maxErrorLength = 600

    /// `environment` 不给就沿用自己的。只等它自己结束；它留在后台的程序还占着输出也不用等
    public static func run(_ path: String, _ arguments: [String], environment: [String: String]? = nil, timeout: Double) async throws -> Output {
        let process = Process()
        let (out, err) = (try Capture(), try Capture())
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = arguments
        if let environment { process.environment = environment }
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = out.writer
        process.standardError = err.writer
        let ended = AsyncStream.makeStream(of: Void.self)
        process.terminationHandler = { _ in ended.continuation.finish() }
        try process.run()
        let watchdog = Task {
            try await Task.sleep(for: .seconds(timeout))
            stop(process)
        }
        defer { watchdog.cancel() }
        // 外面取消了也等它收尾，不然下面读不到结束状态
        for await _ in ended.stream {}
        process.waitUntilExit()
        guard process.terminationReason == .exit else { throw TimedOut() }
        return Output(status: process.terminationStatus, output: try out.text(), errors: String(try err.text().trimmingCharacters(in: .whitespacesAndNewlines).suffix(maxErrorLength)))
    }

    /// 它叫起来的程序和它在同一个进程组，一起停
    private static func stop(_ process: Process) {
        let group = getpgid(process.processIdentifier)
        if group == process.processIdentifier { kill(-group, SIGTERM) } else { process.terminate() }
    }

    /// 输出先写进只有自己看得到的临时文件：建好就从目录里去掉，用完自动没了
    private struct Capture {
        let writer: FileHandle
        private let reader: FileHandle

        init() throws {
            let file = FileManager.default.temporaryDirectory.appending(path: "linzhuo-\(UUID().uuidString)")
            guard FileManager.default.createFile(atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600]) else { throw CocoaError(.fileWriteUnknown) }
            defer { try? FileManager.default.removeItem(at: file) }
            writer = try FileHandle(forWritingTo: file)
            reader = try FileHandle(forReadingFrom: file)
        }

        func text() throws -> String { String(decoding: try reader.readToEnd() ?? Data(), as: UTF8.self) }
    }
}
