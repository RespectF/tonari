import Foundation

/// 和一家服务之间的收发：本机程序走它的输入输出，网址走 HTTP。没办成一律抛 `LinkError`，中途取消抛 `CancellationError`。
protocol ServerWire: Sendable {
    var isOpen: Bool { get }
    func ask(_ request: OutsideTalk.Request, timeout: Duration) async throws -> JSONValue
    func tell(_ note: JSONValue) async throws
    /// 旧版握手谈好的版本，之后每次都要带着
    func settle(on version: String)
    func close()
}

/// 单条消息最多这么大，再大的不收
let maxWireBytes = 8_000_000

/// 本机程序从哪找、给它哪些环境变量。
public struct ProgramSetting: Sendable {
    private static let passed: Set<String> = ["HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
                                              "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "NPM_CONFIG_REGISTRY", "UV_INDEX_URL", "UV_DEFAULT_INDEX"]
    /// 终端里的 PATH 问不到时，看这些常见位置
    private static let common = ["/opt/homebrew/bin", "/usr/local/bin", "~/.local/bin", "~/.bun/bin", "~/.volta/bin", "~/.cargo/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]

    /// 它从这个空文件夹启动
    let folder: URL
    let running = RunningPrograms()
    private let environment: [String: String]
    /// 问终端里的 PATH；`true` 是别用记着的那份，重新问
    private let shellPath: @Sendable (_ isFresh: Bool) async -> String?

    public init(folder: URL, environment: [String: String] = ProcessInfo.processInfo.environment, shellPath: @escaping @Sendable (Bool) async -> String? = { await ShellPath.shared.value(isFresh: $0) }) {
        (self.folder, self.environment, self.shellPath) = (folder, environment, shellPath)
    }

    /// 只带代理、证书这些必要的，别的环境变量里可能有密钥，不给。
    func launch(_ command: String, adding own: [String: String]) async throws -> (path: String, environment: [String: String]) {
        let home = environment["HOME"] ?? NSHomeDirectory()
        // 刚装好的程序，记着的那份 PATH 里可能还没有，再问一次
        for isFresh in [false, true] {
            let folders = ((await shellPath(isFresh))?.split(separator: ":").map(String.init) ?? []) + Self.common.map { $0.replacing(/^~/, with: home) }
            guard let path = Self.find(command, in: folders, home: home) else { continue }
            let kept = environment.filter { Self.passed.contains($0.key.uppercased()) }
            return (path, kept.merging(["PATH": folders.reduce(into: []) { if !$0.contains($1) { $0.append($1) } }.joined(separator: ":")]) { $1 }.merging(own) { $1 })
        }
        throw LinkError(.missing)
    }

    private static func find(_ command: String, in folders: [String], home: String) -> String? {
        let plain = command.hasPrefix("~/") ? home + command.dropFirst() : command
        return (plain.contains("/") ? [plain] : folders.map { "\($0)/\(plain)" }).first {
            var isFolder: ObjCBool = false
            return $0.hasPrefix("/") && FileManager.default.fileExists(atPath: $0, isDirectory: &isFolder) && !isFolder.boolValue && FileManager.default.isExecutableFile(atPath: $0)
        }
    }
}

/// 你终端里的 PATH。从访达启动的 App 拿不到它，问一次登录 shell，之后一直用这份。
public actor ShellPath {
    public static let shared = ShellPath()
    private static let mark = "__linzhuo__"
    private var asked: Task<String?, Never>?

    public func value(isFresh: Bool) async -> String? {
        if let asked, !isFresh { return await asked.value }
        let next = Task { await Self.ask() }
        asked = next
        return await next.value
    }

    private static func ask() async -> String? {
        let environment = ProcessInfo.processInfo.environment
        let shell = environment["SHELL"].flatMap { FileManager.default.isExecutableFile(atPath: $0) ? $0 : nil } ?? "/bin/zsh"
        let known = environment.filter { ["HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG"].contains($0.key) }.merging(["PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]) { $1 }
        guard let result = try? await Command.run(shell, ["-lic", "printf '%s' \"\(mark)$PATH\(mark)\""], environment: known, timeout: 5) else { return nil }
        // 启动时可能还打印了别的，只取两个记号中间的
        let parts = result.output.components(separatedBy: mark)
        return parts.count == 3 && !parts[1].isEmpty ? parts[1] : nil
    }
}
