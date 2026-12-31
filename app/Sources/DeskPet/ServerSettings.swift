import PetCore
import SwiftUI

/// 接一个工具：贴配置，看清楚连哪里、运行什么，再决定连不连。
struct AddServerPage: View {
    @Bindable var desk: AbilityDesk
    @FocusState private var isPasting: Bool

    var body: some View {
        VStack(spacing: 0) {
            SettingsPage(title: L("接一个工具"), summary: L("贴 JSON 配置、网址或一行启动命令都行。先看清楚，再决定连不连。"), back: .init(title: L("本事")) { desk.go(.list) }) {
                pasteBox
                if let draft = desk.draft { explained(draft) } else { Problem(text: desk.problem) }
            }
            .disabled(desk.isConnecting)
            footer
        }
        .onAppear { isPasting = true }
    }

    private var pasteBox: some View {
        TextField(L("配置"), text: $desk.pasted, prompt: Text("\(L("把它 README 里的配置贴在这里"))\n\n{ \"mcpServers\": { … } }\nhttps://…/mcp\nnpx -y …").foregroundStyle(Theme.ink.opacity(0.42)), axis: .vertical)
            .textFieldStyle(.plain)
            .font(.system(size: 11.5, design: .monospaced))
            .autocorrectionDisabled()
            .lineLimit(8, reservesSpace: true)
            .focused($isPasting)
            .padding(.horizontal, 11)
            .padding(.vertical, 9)
            .sunken(12)
    }

    @ViewBuilder private func explained(_ draft: ServerDraft) -> some View {
        SettingsGroup(title: L("看懂了，是这样"), note: notes(draft)) {
            SettingsField(title: L("叫它")) { TextField(L("叫它"), text: $desk.name).paperField() }
            SettingsField(title: draft.how.isLocal ? L("运行") : L("连到")) {
                Text(draft.how.address).font(.system(size: 11.5, design: .monospaced)).textSelection(.enabled).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
            }
            ForEach($desk.secrets, id: \.secret) { $item in SecretRow(item: $item) }
        }
        RiskNote(text: draft.how.isLocal ? L("这会在你电脑上运行一个程序。卡片只管她什么时候叫它，管不了它自己做什么。只接你信得过的。") : L("她用它的工具时，要查的内容会发给这个网址。只接你信得过的。"))
    }

    private func notes(_ draft: ServerDraft) -> String {
        [draft.secrets.isEmpty ? nil : L("这些存进你的钥匙串，设置文件里不留。"), draft.more > 0 ? L("这段里一共有 {count} 个，先接第一个。", ["count": "\(draft.more + 1)"]) : nil].compactMap { $0 }.joined(separator: Language.current == .en ? " " : "")
    }

    private var footer: some View {
        SettingsFooter(notice: desk.isConnecting || desk.draft == nil ? nil : desk.problem.map { .init(text: $0, isError: true) }) {
            Button(L("算了")) { desk.go(.list) }
            Spacer()
            if desk.isConnecting {
                ProgressView().controlSize(.small)
                Text(L("正在连，第一次可能要先下载，等一会儿……")).font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(2)
            }
            Button(L("连上试试")) { desk.connect() }.buttonStyle(PrimaryButtonStyle(size: 12)).disabled(desk.draft == nil || desk.isConnecting)
        }
    }
}

/// 名字可能很长，单独占一行
private struct SecretRow: View {
    @Binding var item: ServerDraft.Filled

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(item.secret.name).font(.system(size: 11.5, design: .monospaced)).foregroundStyle(Theme.faint).lineLimit(1).truncationMode(.middle)
            Group {
                // 参数里的会跟着命令一起运行，不遮住，让你看清楚
                if ServerSecret.isSecret(item.secret.name), item.secret.place != .arg { SecureField(item.secret.name, text: $item.value, prompt: Text(L("要填"))) } else { TextField(item.secret.name, text: $item.value, prompt: Text(L("要填"))) }
            }
            .paperField()
        }
    }
}

/// 刚连上的在这里挑要开哪些，接好以后也在这里改。改完点按钮才算数。
struct ServerPage: View {
    let desk: AbilityDesk
    let server: OutsideServer?
    let isNew: Bool
    @State private var isConfirming = false

    var body: some View {
        if let server {
            VStack(spacing: 0) {
                SettingsPage(title: server.name, summary: isNew ? L("连上了。挑几样要给她用的，少开几样她选得更准，也更省额度。") : L("改完点保存，从下一句话开始生效。"),
                             back: isNew ? .init(title: L("接一个工具")) { desk.go(.adding) } : .init(title: L("本事")) { desk.go(.list) }) {
                    SettingsGroup(title: L("它有 {total} 个工具，开了 {count} 个", ["total": "\(desk.tools.count)", "count": "\(desk.openCount)"]),
                                  note: L("「只查不改」是它自己标的，没标的都当会改东西。会改东西的就算设成「以后都行」，聊天里出现过文件、截图、教过的做法或外面带回来的内容时，还是会先问你。")) {
                        ForEach(desk.tools) { ToolRow(tool: $0, desk: desk) }
                    }
                    if !isNew { connection(server) }
                }
                SettingsFooter(notice: desk.problem.map { .init(text: $0, isError: true) }) {
                    Spacer()
                    Button(isNew ? L("就这些") : L("保存")) { if isNew { desk.keep() } else { desk.save(server.id) } }.buttonStyle(PrimaryButtonStyle(size: 12))
                }
            }
        } else {
            // 挑到一半放太久，已经断开了
            SettingsPage(title: L("接一个工具"), summary: L("连接已经断了，再连一次"), back: .init(title: L("本事")) { desk.go(isNew ? .adding : .list) }) {}
        }
    }

    @ViewBuilder private func connection(_ server: OutsideServer) -> some View {
        SettingsGroup(title: L("怎么连的")) { Text(server.how.address).font(.system(size: 11.5, design: .monospaced)).textSelection(.enabled).fixedSize(horizontal: false, vertical: true) }
        Button(L("断开并删除"), role: .destructive) { isConfirming = true }
            .buttonStyle(SoftButtonStyle(size: 12))
            .confirmationDialog(L("断开并删除「{name}」？填过的密钥一起删掉。", ["name": server.name]), isPresented: $isConfirming) { Button(L("断开并删除"), role: .destructive) { desk.remove(server.id) } }
    }
}

private struct ToolRow: View {
    let tool: OutsideTool
    let desk: AbilityDesk

    private var summary: String { String((tool.summary.split(separator: "\n").first ?? "").prefix(160)) }

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(tool.title).font(Theme.font(13, .medium)).lineLimit(1)
                    Tag(text: tool.kind == .look ? L("只查不改") : L("会改东西"), isStrong: tool.kind == .change)
                }
                if !summary.isEmpty || tool.hasTitle {
                    (Text(summary) + Text(summary.isEmpty || !tool.hasTitle ? "" : " · ") + Text(tool.hasTitle ? tool.name : "").font(.system(size: 10.5, design: .monospaced)))
                        .font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(2).help(tool.summary)
                }
            }
            .opacity(tool.isOn ? 1 : 0.6)
            Spacer(minLength: 0)
            if tool.isOn {
                Picker(L("{name}要不要问", ["name": tool.title]), selection: Binding(get: { tool.mode }, set: { mode in desk.change(tool.name) { $0.mode = mode } })) {
                    Text(L("每次问我")).tag(OutsideTool.Mode.ask)
                    Text(L("以后都行")).tag(OutsideTool.Mode.always)
                }
                .labelsHidden()
                .controlSize(.small)
                .fixedSize()
            }
            SmallSwitch(label: L("开着{name}", ["name": tool.title]), isOn: tool.isOn) { isOn in desk.change(tool.name) { $0.isOn = isOn } }
        }
    }
}
