import PetCore
import SwiftUI

struct CharacterSettings: View {
    @Bindable var model: SettingsModel
    @State private var isConfirmingRemoval = false

    var body: some View {
        VStack(spacing: 0) {
            SettingsPage(title: L("角色和模型")) {
                cards
                SettingsGroup(title: L("用什么模型说话"), note: footnote) { brain }
                if model.draft.brain.kind == .api { UsageSettings(paths: model.controller.paths) }
                SettingsGroup(title: L("她是谁")) {
                    SettingsField(title: L("名字")) { TextField(L("名字"), text: $model.draft.name).paperField() }
                    SettingsField(title: L("外貌")) { TextField(L("外貌"), text: $model.draft.look, prompt: Text(L("一句话，让她知道自己长什么样")), axis: .vertical).lineLimit(1...4).paperField() }
                    SettingsField(title: L("性格")) { TextField(L("性格"), text: $model.draft.persona, axis: .vertical).lineLimit(4...12).paperField() }
                }
            }
            footer
        }
    }

    private var cards: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(model.packs) { pack in
                    CharacterCard(portrait: model.portrait(of: pack), name: model.name(of: pack), tagline: pack.preset.tagline,
                                  accent: Theme.color(pack.preset.accent).map { Color(nsColor: $0) } ?? Theme.accent,
                                  isSelected: pack.id == model.selected, isOnDesk: pack.id == model.controller.config.character) { model.select(pack.id) }
                }
                Button { model.addCharacter() } label: {
                    VStack(spacing: 8) {
                        Image(systemName: "photo.badge.plus").font(.system(size: 22, weight: .regular))
                        Text(L("用自己的图")).font(Theme.font(12, .semibold))
                        Text(L("本机抠图，不上传")).font(Theme.font(10.5))
                    }
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 8)
                    .foregroundStyle(Theme.faint)
                    .frame(width: CharacterCard.size.width, height: CharacterCard.size.height)
                    .background(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.ink.opacity(0.25), style: StrokeStyle(lineWidth: 1.25, dash: [5, 4])))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            // 留给卡片的影子，不然会被裁掉
            .padding(.vertical, 6)
            .padding(.horizontal, 4)
        }
        .padding(.horizontal, -4)
        .disabled(model.isBusy)
    }

    @ViewBuilder private var brain: some View {
        SettingsField(title: L("接入")) {
            Picker(L("接入"), selection: $model.draft.brain.kind) { ForEach(BrainKind.allCases, id: \.self) { Text($0.title).tag($0) } }.pickerStyle(.segmented).labelsHidden()
        }
        if model.draft.brain.kind == .api {
            APIFields(model: model)
        } else {
            SettingsField(title: L("模型")) { TextField(L("模型"), text: $model.draft.brain.model, prompt: Text(model.draft.brain.kind == .codex ? L("留空用账号默认的") : "sonnet")).paperField() }
            SettingsField(title: L("程序位置")) {
                TextField(L("程序位置"), text: $model.draft.brain.path, prompt: Text(model.draft.brain.executable ?? L("没找到 {command}，装好后会自动识别", ["command": model.draft.brain.kind.command]))).paperField()
            }
        }
    }

    private var footnote: String {
        switch model.draft.brain.kind {
        case .claudeCode: L("用这台电脑上登录好的 Claude Code，走订阅额度，不用填密钥")
        case .codex: L("用这台电脑上登录好的 Codex，走 ChatGPT 额度，不用填密钥")
        case .api: L("密钥存在钥匙串，只发给上面这个地址")
        }
    }

    private var footer: some View {
        SettingsFooter(notice: model.notice) {
            Group {
                Button(L("恢复预设")) { model.restorePreset() }
                if let pack = model.pack, !pack.isBuiltIn {
                    Button(L("打开图片文件夹")) { model.revealCharacter() }
                    Button(L("删除形象"), role: .destructive) { isConfirmingRemoval = true }
                }
                Spacer()
                if model.isBusy { ProgressView().controlSize(.small) } else if model.hasCharacterEdits { Text(L("改动还没保存")).font(Theme.font(11)).foregroundStyle(Theme.faint) }
                Button(L("测试连接")) { model.tryOut() }.help(L("用上面填的模型真的说一句，确认能通"))
                Button(model.isCurrent ? L("保存") : L("保存并换她上桌")) { model.save() }
                    .buttonStyle(PrimaryButtonStyle(size: 12))
                    .keyboardShortcut(.defaultAction)
                    // 自己的形象随时能点：往图片文件夹里加了图，靠它重新读一遍
                    .disabled(model.isCurrent && !model.hasCharacterEdits && model.pack?.isBuiltIn != false)
            }
            .disabled(model.isBusy)
        }
        .confirmationDialog(L("删除「{name}」这个形象？", ["name": model.draft.name]), isPresented: $isConfirmingRemoval) {
            Button(L("放进废纸篓"), role: .destructive) { model.removeCharacter() }
        } message: { Text(L("图片和设定会移到废纸篓，聊天记录和日记留着。")) }
    }
}

/// 一张角色卡；新人引导里也用。
struct CharacterCard: View {
    /// 设置页一排放得下三个人加「用自己的图」；高度给英文简介留三行
    static let size = CGSize(width: 117, height: 196)

    let portrait: CGImage?
    let name: String
    let tagline: String
    let accent: Color
    let isSelected: Bool
    let isOnDesk: Bool
    let action: () -> Void
    @State private var isHovered = false

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: 16, style: .continuous) }

    var body: some View {
        Button(action: action) {
            VStack(spacing: 0) {
                Group {
                    if let portrait { Image(decorative: portrait, scale: 1).resizable().interpolation(.high).scaledToFit() } else { Color.clear }
                }
                .padding(.top, 8)
                .frame(width: Self.size.width, height: 128)
                .background(LinearGradient(colors: [accent.opacity(0.34), accent.opacity(0.10)], startPoint: .top, endPoint: .bottom))
                VStack(spacing: 2) {
                    Text(name).font(Theme.font(13, .bold)).lineLimit(1)
                    Text(tagline).font(Theme.font(10)).foregroundStyle(Theme.faint).multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.85)
                }
                .padding(.horizontal, 6)
                .frame(maxHeight: .infinity)
            }
            .frame(width: Self.size.width, height: Self.size.height)
            .background(Theme.raised)
            .clipShape(shape)
            .overlay(shape.strokeBorder(isSelected ? accent : Theme.ink.opacity(0.12), lineWidth: isSelected ? 2 : 0.75))
            .overlay(alignment: .topLeading) { if isOnDesk { badge } }
            .shadow(color: Theme.ink.opacity(isHovered || isSelected ? 0.18 : 0.08), radius: isHovered ? 5 : 3, y: isHovered ? 3 : 1.5)
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .onPointer { isHovered = $0 }
        .animation(.easeOut(duration: 0.15), value: isHovered)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var badge: some View {
        Text(L("在桌上")).font(Theme.font(10, .bold)).foregroundStyle(Theme.ink).padding(.horizontal, 7).padding(.vertical, 2.5).background(Capsule(style: .circular).fill(Theme.raised)).padding(8)
    }
}
