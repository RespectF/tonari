import PetCore
import SwiftUI

struct CharacterSettings: View {
    @Bindable var model: SettingsModel
    @State private var isConfirmingRemoval = false

    var body: some View {
        VStack(spacing: 0) {
            SettingsPage(title: "角色和模型", summary: "挑一个人坐你旁边，再给她选个会说话的脑子。改完点保存才生效。") {
                cards
                SettingsGroup(title: "用什么模型说话", note: footnote) { brain }
                SettingsGroup(title: "她是谁") {
                    SettingsField(title: "名字") { TextField("名字", text: $model.draft.name).paperField() }
                    SettingsField(title: "外貌") { TextField("外貌", text: $model.draft.look, prompt: Text("一句话，让她知道自己长什么样"), axis: .vertical).lineLimit(1...4).paperField() }
                    SettingsField(title: "性格") { TextField("性格", text: $model.draft.persona, axis: .vertical).lineLimit(4...12).paperField() }
                }
            }
            footer
        }
    }

    private var cards: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 12) {
                ForEach(model.packs) { pack in
                    CharacterCard(portrait: model.portrait(of: pack), name: model.name(of: pack), tagline: pack.preset.tagline,
                                  accent: Theme.color(pack.preset.accent).map { Color(nsColor: $0) } ?? Theme.accent,
                                  isSelected: pack.id == model.selected, isOnDesk: pack.id == model.controller.config.character) { model.select(pack.id) }
                }
                Button { model.addCharacter() } label: {
                    VStack(spacing: 8) {
                        Image(systemName: "photo.badge.plus").font(.system(size: 22, weight: .regular))
                        Text("用自己的图").font(Theme.font(12, .semibold))
                        Text("本机抠图，不上传").font(Theme.font(10.5))
                    }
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
        SettingsField(title: "接入") {
            Picker("接入", selection: $model.draft.brain.kind) { ForEach(BrainKind.allCases, id: \.self) { Text($0.title).tag($0) } }.pickerStyle(.segmented).labelsHidden()
        }
        if model.draft.brain.kind == .api {
            SettingsField(title: "接口地址") {
                TextField("接口地址", text: $model.draft.brain.baseURL, prompt: Text("https://api.deepseek.com/v1"))
                    .paperField()
                    .onChange(of: model.draft.brain.baseURL) { model.addressChanged(from: $0, to: $1) }
                pick("常用") { ForEach(APIChat.providers, id: \.name) { item in Button(item.name) { model.draft.brain.baseURL = item.baseURL } } }
            }
            SettingsField(title: "密钥") {
                SecureField("密钥", text: $model.newKey, prompt: Text(model.hasKey ? "已存在钥匙串里，重新填会覆盖" : "粘贴你的 API key")).paperField()
                if model.hasKey { Button("删除", role: .destructive) { model.removeKey() }.buttonStyle(SoftButtonStyle()) }
            }
            SettingsField(title: "模型") {
                TextField("模型", text: $model.draft.brain.model, prompt: Text("模型名")).paperField()
                if model.models.isEmpty { Button("读取列表") { model.fetchModels() }.buttonStyle(SoftButtonStyle()).disabled(model.isBusy) } else {
                    pick("选一个") { ForEach(model.models, id: \.self) { id in Button(id) { model.draft.brain.model = id } } }
                }
            }
        } else {
            SettingsField(title: "模型") { TextField("模型", text: $model.draft.brain.model, prompt: Text(model.draft.brain.kind == .codex ? "留空用账号默认的" : "sonnet")).paperField() }
            SettingsField(title: "程序位置") {
                TextField("程序位置", text: $model.draft.brain.path, prompt: Text(model.draft.brain.executable ?? "没找到 \(model.draft.brain.kind.command)，装好后会自动识别")).paperField()
            }
        }
    }

    private func pick(_ title: String, @ViewBuilder items: () -> some View) -> some View {
        Menu(title, content: items).menuStyle(.button).buttonStyle(SoftButtonStyle()).fixedSize()
    }

    private var footnote: String {
        switch model.draft.brain.kind {
        case .claudeCode: "用本机已登录的 Claude Code，走你的订阅额度，不需要密钥。"
        case .codex: "用本机已登录的 Codex（ChatGPT 桌面版自带），走你的 ChatGPT 额度，不需要密钥。"
        case .api: "支持 OpenAI 兼容接口。密钥只存在系统钥匙串，只发给上面这个地址，费用由服务商向你收取。"
        }
    }

    private var footer: some View {
        SettingsFooter(notice: model.notice) {
            Group {
                Button("恢复预设") { model.restorePreset() }
                if let pack = model.pack, !pack.isBuiltIn {
                    Button("打开图片文件夹") { model.revealCharacter() }
                    Button("删除形象", role: .destructive) { isConfirmingRemoval = true }
                }
                Spacer()
                if model.isBusy { ProgressView().controlSize(.small) } else if model.hasCharacterEdits { Text("改动还没保存").font(Theme.font(11)).foregroundStyle(Theme.faint) }
                Button("试一句") { model.tryOut() }.help("用上面填的模型真的说一句，确认能通")
                Button(model.isCurrent ? "保存" : "保存并换她上桌") { model.save() }
                    .buttonStyle(PrimaryButtonStyle(size: 12))
                    .keyboardShortcut(.defaultAction)
                    // 自己的形象随时能点：往图片文件夹里加了图，靠它重新读一遍
                    .disabled(model.isCurrent && !model.hasCharacterEdits && model.pack?.isBuiltIn != false)
            }
            .disabled(model.isBusy)
        }
        .confirmationDialog("删除「\(model.draft.name)」这个形象？", isPresented: $isConfirmingRemoval) {
            Button("放进废纸篓", role: .destructive) { model.removeCharacter() }
        } message: { Text("图片和设定会移到废纸篓，聊天记录和日记留着。") }
    }
}

private struct CharacterCard: View {
    static let size = CGSize(width: 124, height: 188)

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
                    Text(tagline).font(Theme.font(10)).foregroundStyle(Theme.faint).multilineTextAlignment(.center).lineLimit(2)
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
        Text("在桌上").font(Theme.font(10, .bold)).foregroundStyle(Theme.ink).padding(.horizontal, 7).padding(.vertical, 2.5).background(Capsule(style: .circular).fill(Theme.raised)).padding(8)
    }
}
