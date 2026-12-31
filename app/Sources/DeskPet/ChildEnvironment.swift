import Foundation

/// 给子程序的环境变量：只传必要的，再把常见的安装位置补进 PATH（从访达启动的 App 拿不到终端里的）。
enum ChildEnvironment {
    private static let passed = ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "DSH_HOME",
                                 "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"]

    /// `program` 所在的文件夹排在最前面：它要用的运行环境多半和它装在一起
    static func make(beside program: String?, adding extra: [String: String] = [:]) -> [String: String] {
        let folders = (program.map { [URL(fileURLWithPath: $0).deletingLastPathComponent().path] } ?? []) + ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        return ProcessInfo.processInfo.environment.filter { passed.contains($0.key) }
            .merging(["PATH": folders.joined(separator: ":")]) { $1 }
            .merging(extra) { $1 }
    }
}
