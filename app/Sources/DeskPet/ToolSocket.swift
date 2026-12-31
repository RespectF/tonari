import Foundation
import PetCore

/// 桌宠和聊天进程之间的本机通道，放在仅本人可读的数据目录里，不开网络端口。
final class ToolSocket: Sendable {
    /// 每条连接先领一个会话号，聊天中断后旧号作废，排队的请求不再执行
    typealias Handler = @Sendable (_ line: Data, _ session: UUID) async -> Data?

    private let path: String
    private let source: any DispatchSourceRead

    init(path: String, session: @escaping @Sendable () async -> UUID, handler: @escaping Handler) throws {
        self.path = path
        try Self.clearLeftover(at: path)
        let descriptor = try UnixSocket.open(path) { address, length in { bind($0, address, length) } }
        guard chmod(path, 0o600) == 0, listen(descriptor, 4) == 0 else {
            close(descriptor)
            throw ToolError("工具通道打不开（错误 \(errno)）")
        }
        source = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: DispatchQueue(label: "desk-pet.tools"))
        source.setEventHandler {
            let client = accept(descriptor, nil, nil)
            guard client >= 0 else { return }
            guard Self.isOurs(client) else { close(client); return }
            Self.serve(FileHandle(fileDescriptor: client, closeOnDealloc: true), session, handler)
        }
        source.setCancelHandler { close(descriptor) }
        source.resume()
    }

    /// 只认桌宠自己开的聊天进程叫起来的：往上找几层，找得到桌宠才算。别的程序连上来，就能不经你点头用她的工具
    private static func isOurs(_ client: Int32) -> Bool {
        var (pid, size) = (pid_t(0), socklen_t(MemoryLayout<pid_t>.size))
        guard getsockopt(client, SOL_LOCAL, LOCAL_PEERPID, &pid, &size) == 0 else { return false }
        for _ in 0..<8 where pid > 1 && pid != getpid() { pid = parent(of: pid) }
        return pid == getpid()
    }

    private static func parent(of pid: pid_t) -> pid_t {
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        var info = proc_bsdinfo()
        return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size ? pid_t(info.pbi_ppid) : 0
    }

    /// 上次异常退出会留下通道文件。能连上说明另一只桌宠正在用，不抢；连不上才清掉。
    private static func clearLeftover(at path: String) throws {
        guard FileManager.default.fileExists(atPath: path) else { return }
        if let live = try? UnixSocket.open(path, { address, length in { connect($0, address, length) } }) {
            close(live)
            throw ToolError("另一只桌宠正在用工具通道")
        }
        unlink(path)
    }

    func shutdown() {
        source.cancel()
        unlink(path)
    }

    /// 一条连接里逐条处理：有卡片在等你点时，后面的先排队。
    private static func serve(_ client: FileHandle, _ session: @escaping @Sendable () async -> UUID, _ handler: @escaping Handler) {
        let (stream, continuation) = AsyncStream.makeStream(of: Data.self)
        client.readabilityHandler = { handle in
            let data = handle.availableData
            guard data.isEmpty else {
                continuation.yield(data)
                return
            }
            handle.readabilityHandler = nil
            continuation.finish()
        }
        Task {
            let ticket = await session()
            var splitter = LineSplitter()
            for await chunk in stream {
                let step = splitter.feeding(chunk)
                splitter = step.splitter
                for line in step.lines {
                    guard let reply = await handler(line, ticket) else { continue }
                    do { try client.write(contentsOf: reply) } catch { return }
                }
            }
        }
    }
}

enum UnixSocket {
    typealias Attach = (UnsafePointer<sockaddr>, socklen_t) -> (Int32) -> Int32

    static func open(_ path: String, _ attach: Attach) throws -> Int32 {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8) + [0]
        guard bytes.count <= MemoryLayout.size(ofValue: address.sun_path) else { throw ToolError("数据目录的路径太长，工具用不了") }
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
        let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
        guard descriptor >= 0 else { throw ToolError("工具通道建不起来（错误 \(errno)）") }
        let status = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { attach($0, socklen_t(MemoryLayout<sockaddr_un>.size))(descriptor) }
        }
        guard status == 0 else {
            close(descriptor)
            throw ToolError("工具通道连不上（错误 \(errno)）")
        }
        return descriptor
    }
}

/// `DeskPet --mcp <通道>`：由 claude 启动，只负责把它的输入输出接到桌宠主程序，自己不做任何事。
enum ToolRelay {
    static func run(path: String) -> Never {
        signal(SIGPIPE, SIG_IGN)
        do {
            let descriptor = try UnixSocket.open(path) { address, length in { connect($0, address, length) } }
            Thread.detachNewThread {
                pump(from: descriptor, to: STDOUT_FILENO)
                exit(0)
            }
            pump(from: STDIN_FILENO, to: descriptor)
            exit(0)
        } catch {
            FileHandle.standardError.write(Data("\(error.localizedDescription)\n".utf8))
            exit(1)
        }
    }

    private static func pump(from input: Int32, to output: Int32) {
        var buffer = [UInt8](repeating: 0, count: 16384)
        while true {
            let count = read(input, &buffer, buffer.count)
            guard count > 0 else { return }
            var sent = 0
            while sent < count {
                let written = buffer.withUnsafeBytes { write(output, $0.baseAddress! + sent, count - sent) }
                guard written > 0 else { return }
                sent += written
            }
        }
    }
}
