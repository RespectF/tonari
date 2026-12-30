import AppKit
import PetCore
import SwiftUI

struct WorkSettings: View {
    private struct Coder: Identifiable {
        let name: String
        let key: String
        /// 状态文件里写的来源
        let source: String
        let steps: String

        var id: String { key }
    }

    private static let source = PluginSource.locate(stamped: Bundle.main.object(forInfoDictionaryKey: "LinzhuoSource") as? String, resources: Bundle.main.resourceURL)
    private static var note: String {
        switch source {
        case .found: "把命令粘贴到终端运行。只往本机写项目文件夹名和状态，不记对话内容。"
        case .notInstalled: "先退出她，把「邻桌」拖进「应用程序」再打开，这里就能复制命令了。"
        case .missing: "没找到插件文件，重新下载一次「邻桌」再试。"
        }
    }
    private static let coders = [
        Coder(name: "Claude Code", key: "claude", source: "claude-code", steps: "装好后新开的会话生效。"),
        Coder(name: "Codex", key: "codex", source: "codex", steps: "装好后要在 Codex 里输入 /hooks 点一次信任，桌面版在「设置 → Hooks」。"),
        Coder(name: "DeepSeek Harness", key: "deepseek", source: "deepseek-harness", steps: "会在它的启动配置 ~/.dsh/cordis.patch.yml 末尾加三行（原文件会备份），重开 Harness 生效。"),
    ]

    let model: SettingsModel
    @State private var heard: [String: String] = [:]
    @State private var copied: String?

    var body: some View {
        SettingsPage(title: "工作提醒", summary: "谁干完活了、谁在等你点头，她会告诉你。三个可以都接，不管桌面上是谁都会提醒。") {
            SettingsGroup(title: "接上编程助手", note: Self.note) { ForEach(Self.coders, content: row) }
        }
        .task {
            while !Task.isCancelled {
                heard = model.heardFrom()
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    private func row(_ coder: Coder) -> some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(coder.name).font(Theme.font(14, .bold))
                HStack(spacing: 6) {
                    Circle().fill(heard[coder.source] == nil ? Theme.ink.opacity(0.25) : Color(nsColor: .systemGreen)).frame(width: 7, height: 7).accessibilityHidden(true)
                    Text(heard[coder.source] ?? "一天内没收到过消息").font(Theme.font(12, .medium))
                }
                Text(coder.steps).font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            Button(copied == coder.key ? "复制好了 ✓" : "复制安装命令") { copy(coder.key) }.buttonStyle(SoftButtonStyle()).disabled(Self.source.command(for: coder.key) == nil)
        }
        .padding(.vertical, 2)
    }

    private func copy(_ key: String) {
        guard let command = Self.source.command(for: key) else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(command, forType: .string)
        copied = key
        Task {
            try? await Task.sleep(for: .seconds(2))
            if copied == key { copied = nil }
        }
    }
}
