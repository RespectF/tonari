import AppKit
import PetCore
import SwiftUI

/// 选她靠什么说话，再当场测一下通不通。
struct BrainStep: View {
    private static let fieldsID = "fields"
    /// 放不下时底边淡出，看得出下面还有
    private static let fade: CGFloat = 10

    let model: GuideModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(BrainKind.allCases, id: \.self) { kind in
                            BrainOption(kind: kind, isSelected: model.brain.kind == kind, isInstalled: model.installed.contains(kind)) { model.choose(kind) }
                        }
                        if model.brain.kind == .api { fields.id(Self.fieldsID) }
                    }
                    .padding(4)
                    .padding(.bottom, Self.fade)
                    .slimScroller()
                }
                .scrollBounceBehavior(.basedOnSize)
                // 英文、日文放不下时，要填的几行可能在下面，翻过去给你看
                .onChange(of: model.brain.kind) { if model.brain.kind == .api { withAnimation { scroll.scrollTo(Self.fieldsID, anchor: .bottom) } } }
            }
            .mask(VStack(spacing: 0) {
                Color.black
                LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: Self.fade)
            })
            .padding(-4)
            trial.padding(.vertical, 12)
        }
        .onChange(of: model.brain) { model.brainChanged() }
    }

    private var fields: some View {
        SettingsGroup(title: "") {
            SettingsField(title: L("服务商")) { ProviderPicker(model: model) }
            APIFields(model: model.settings, hasShortcuts: false)
        }
    }

    private var trial: some View {
        HStack(alignment: .center, spacing: 10) {
            Button(L("测试连接")) { model.tryOut() }.buttonStyle(SoftButtonStyle(size: 12.5)).disabled(model.trial == .running)
            switch model.trial {
            case .idle:
                // 读列表、换地址的提示也显示在这里
                if let notice = model.settings.notice { result(notice.text, isError: notice.isError) } else { hint(L("先不接也行，以后在设置里接")) }
            case .running:
                ProgressView().controlSize(.small)
                hint(L("正在试…"))
            case let .reached(count): result(L("能连上，找到 {count} 个模型。选一个，再测一次", ["count": "\(count)"]), isError: false)
            case .connected: StatusTag(text: L("连上了"))
            case let .failed(reason): result(reason, isError: true)
            }
            Spacer(minLength: 0)
        }
        .frame(minHeight: 30)
    }

    private func result(_ text: String, isError: Bool) -> some View {
        Text(text).font(Theme.font(11.5, .medium)).foregroundStyle(isError ? Theme.danger : Theme.ink).lineLimit(3).textSelection(.enabled).help(text)
    }

    private func hint(_ text: String) -> some View { Text(text).font(Theme.font(11.5)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true) }
}

/// 几个里选一个的卡片：左边圆点，右边可以放状态
struct ChoiceCard<Label: View, Trailing: View>: View {
    let isSelected: Bool
    var padding: CGFloat = 9
    let action: () -> Void
    @ViewBuilder let label: Label
    @ViewBuilder let trailing: Trailing
    @State private var isHovered = false

    var body: some View {
        HStack(spacing: 11) {
            Button(action: action) {
                HStack(spacing: 11) {
                    Image(systemName: isSelected ? "largecircle.fill.circle" : "circle").font(.system(size: 15, weight: .medium)).foregroundStyle(isSelected ? Theme.deep : Theme.ink.opacity(0.35))
                    label
                    Spacer(minLength: 0)
                }
                .padding(.vertical, padding)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            trailing
        }
        .padding(.horizontal, 13)
        .raisedCard(12, stroke: isSelected ? Theme.accent : Theme.ink.opacity(isHovered ? 0.22 : 0.10))
        .onPointer { isHovered = $0 }
    }
}

/// 一种接入方式。以后多一种，在 `BrainKind` 里加上，这里补一句说明就行。
private struct BrainOption: View {
    let kind: BrainKind
    let isSelected: Bool
    let isInstalled: Bool
    let action: () -> Void

    private var detail: String {
        switch kind {
        case .claudeCode: L("用这台电脑上登录好的 Claude Code，走订阅额度，不用填密钥")
        case .codex: L("用这台电脑上登录好的 Codex，走 ChatGPT 额度，不用填密钥")
        case .api: L("填接口地址和密钥。DeepSeek、OpenAI、Kimi、本机 Ollama 都行")
        }
    }

    var body: some View {
        ChoiceCard(isSelected: isSelected, action: action) {
            VStack(alignment: .leading, spacing: 2) {
                Text(kind.title).font(Theme.font(13, .bold))
                Text(detail).font(Theme.font(11)).foregroundStyle(Theme.faint).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            }
        } trailing: { status }
    }

    @ViewBuilder private var status: some View {
        if let guide = kind.installGuide {
            if isInstalled { StatusTag(text: L("已装好")) } else {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(L("没找到")).font(Theme.font(11.5, .medium)).foregroundStyle(Theme.faint)
                    Link(L("怎么安装"), destination: guide).font(Theme.font(11, .semibold)).foregroundStyle(Theme.deep).onPointer { ($0 ? NSCursor.pointingHand : .arrow).set() }
                }
                .fixedSize()
            }
        }
    }
}

/// 常见的服务商，选了就把地址填好
private struct ProviderPicker: View {
    private static let custom = ""

    let model: GuideModel

    private var known: String { APIChat.providers.first { $0.baseURL == model.brain.baseURL }?.baseURL ?? Self.custom }

    var body: some View {
        Picker(L("服务商"), selection: Binding(get: { known }, set: { if $0 != known { model.use(provider: $0) } })) {
            ForEach(APIChat.providers, id: \.baseURL) { Text($0.name).tag($0.baseURL) }
            Divider()
            Text(L("其他")).tag(Self.custom)
        }
        .labelsHidden()
        .fixedSize()
    }
}
