import Foundation

/// 能接上工作提醒的编程助手；原始值是 `connect.sh` 的参数。
public enum Coder: String, CaseIterable, Identifiable, Sendable {
    case claude, codex, deepseek

    public var id: Self { self }

    /// 产品名，不翻译
    public var name: String {
        switch self {
        case .claude: "Claude Code"
        case .codex: "Codex"
        case .deepseek: "DeepSeek Harness"
        }
    }

    /// 状态文件里写的来源
    public var source: String {
        switch self {
        case .claude: "claude-code"
        case .codex: "codex"
        case .deepseek: "deepseek-harness"
        }
    }

    /// 接好以后告诉你的话
    public var success: String {
        switch self {
        case .claude: L("接好了，新开的会话生效")
        case .codex: L("接好了。还差一步：在 Codex 里输入 /hooks 信任 desk-pet，桌面版在「设置 → Hooks」")
        case .deepseek: L("接好了，几秒后生效；没反应就重开 DeepSeek Harness")
        }
    }

    /// 从报错里挑一行给你看：`connect.sh` 中英各说一遍，挑你看得懂的；对方自己报的错只有一种语言，就用最后一行。
    public static func reason(in errors: String) -> String? {
        let lines = errors.replacing(/\u{1B}\[[0-9;]*[A-Za-z]/, with: "").split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        let readsChinese = [.zhHans, .zhHant].contains(Language.current)
        return lines.last { $0.contains(/\p{Han}/) == readsChinese } ?? lines.last
    }
}

/// 在这台电脑上找编程助手。只看有没有装、插件在不在，不读它们的登录信息。
public struct CoderPlace: Sendable {
    private let home: URL
    private let environment: [String: String]
    private let harnessApp: URL

    public init(home: URL = .homeDirectory, environment: [String: String] = ProcessInfo.processInfo.environment, harnessApp: URL = URL(filePath: "/Applications/DeepSeek Harness.app")) {
        (self.home, self.environment, self.harnessApp) = (home, environment, harnessApp)
    }

    private func folder(_ variable: String, _ usual: String) -> URL { environment[variable].map { URL(filePath: $0) } ?? home.appending(path: usual) }
    private var harnessHome: URL { folder("DSH_HOME", ".dsh") }

    public func isInstalled(_ coder: Coder) -> Bool {
        switch coder {
        case .claude: BrainConfig(kind: .claudeCode).executable != nil
        case .codex: BrainConfig(kind: .codex).executable != nil
        case .deepseek: [harnessApp, harnessHome].contains { FileManager.default.fileExists(atPath: $0.path) }
        }
    }

    /// `plugin` 是现在这份插件的位置
    public func isConnected(_ coder: Coder, plugin: String?) -> Bool {
        switch coder {
        case .claude: hasClaudePlugin
        case .codex: hasCodexPlugin
        case .deepseek: plugin.map(hasHarnessEntry) ?? false
        }
    }

    private static let pluginName = "desk-pet"

    private var hasClaudePlugin: Bool {
        struct Installed: Decodable {
            struct Anything: Decodable {}
            let plugins: [String: Anything]
        }
        guard let data = try? Data(contentsOf: folder("CLAUDE_CONFIG_DIR", ".claude").appending(path: "plugins/installed_plugins.json")),
              let installed = try? JSONDecoder().decode(Installed.self, from: data) else { return false }
        return installed.plugins.keys.contains { $0.hasPrefix("\(Self.pluginName)@") }
    }

    /// 装上的插件会在 `plugins/cache/<市场>/<插件>` 留一份，卸载时一起删掉
    private var hasCodexPlugin: Bool {
        let cache = folder("CODEX_HOME", ".codex").appending(path: "plugins/cache")
        let markets = (try? FileManager.default.contentsOfDirectory(at: cache, includingPropertiesForKeys: nil)) ?? []
        return markets.contains { FileManager.default.fileExists(atPath: $0.appending(path: Self.pluginName).path) }
    }

    /// 写着的路径要是现在这份才算，换过安装位置的要重新接一次
    private func hasHarnessEntry(plugin: String) -> Bool {
        guard let text = try? String(contentsOf: harnessHome.appending(path: "cordis.patch.yml"), encoding: .utf8) else { return false }
        let path = "\(plugin)/integrations/deepseek-harness/desk-pet-status.mjs".replacingOccurrences(of: "'", with: "''")
        return text.split(separator: "\n").contains { line in
            !line.trimmingCharacters(in: .whitespaces).hasPrefix("#") && line.contains("id: desk-pet-status") && line.contains("'\(path)'")
        }
    }
}
