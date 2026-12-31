import AppKit
import PetCore
import SwiftUI

struct WorkSettings: View {
    let model: SettingsModel
    @State var connector = CoderConnector()
    @State private var heard: [String: String] = [:]
    @State private var copied: Coder?

    private var note: String {
        switch connector.source {
        case .found: L("点「接上」就行；想自己来，就复制命令粘贴到终端运行。只往本机写项目文件夹名和状态，不记对话内容。")
        case .notInstalled: L("先退出她，把「邻桌」拖进「应用程序」再打开，这里就能接上了。")
        case .missing: L("没找到插件文件，重新下载一次「邻桌」再试。")
        }
    }

    private func steps(_ coder: Coder) -> String {
        switch coder {
        case .claude: L("装好后新开的会话生效。")
        case .codex: L("装好后要在 Codex 里输入 /hooks 点一次信任，桌面版在「设置 → Hooks」。")
        case .deepseek: L("会在它的启动配置 ~/.dsh/cordis.patch.yml 末尾加三行（原文件会备份），几秒后生效；没反应就重开它。")
        }
    }

    var body: some View {
        SettingsPage(title: L("工作提醒"), summary: L("谁干完活了、谁在等你点头，她会告诉你。三个可以都接，不管桌面上是谁都会提醒。")) {
            SettingsGroup(title: L("接上你的编程助手"), note: note) { ForEach(Coder.allCases, content: row) }
        }
        .task {
            while !Task.isCancelled {
                heard = model.heardFrom()
                connector.refresh()
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    private func row(_ coder: Coder) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            CoderRow(coder: coder, connector: connector) {
                Button(copied == coder ? L("复制好了 ✓") : L("复制安装命令")) { copy(coder) }.buttonStyle(SoftButtonStyle(size: 11.5)).disabled(connector.source.command(for: coder.rawValue) == nil)
            }
            HStack(spacing: 6) {
                Circle().fill(heard[coder.source] == nil ? Theme.ink.opacity(0.25) : Color(nsColor: .systemGreen)).frame(width: 7, height: 7).accessibilityHidden(true)
                Text(heard[coder.source] ?? L("一天内没收到过消息")).font(Theme.font(12, .medium))
            }
            Text(steps(coder)).font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 2)
    }

    private func copy(_ coder: Coder) {
        guard let command = connector.source.command(for: coder.rawValue) else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(command, forType: .string)
        copied = coder
        Task {
            try? await Task.sleep(for: .seconds(2))
            if copied == coder { copied = nil }
        }
    }
}
