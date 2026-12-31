import PetCore
import SwiftUI

/// 引导右边的一页：标题、一句说明，下面是这一步的内容。
struct GuidePage: View {
    let model: GuideModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).font(Theme.font(22, .bold)).fixedSize(horizontal: false, vertical: true)
            if let summary { Text(summary).font(Theme.font(12.5)).foregroundStyle(Theme.faint).lineSpacing(2).fixedSize(horizontal: false, vertical: true).padding(.top, 5) }
            content.padding(.top, 16)
        }
        .padding(.horizontal, 28)
        .padding(.top, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var title: String {
        switch model.step {
        case .hello: L("初次见面，请多关照")
        case .person: L("挑一个人坐你旁边")
        case .brain: L("给她接上会说话的脑子")
        case .coders: L("让她盯着你的编程助手")
        case .you: L("她该怎么叫你")
        case .ready: L("安顿好了")
        }
    }

    private var summary: String? {
        switch model.step {
        case .hello: L("花一分钟安顿一下。每一步都能跳过，以后在设置里都能改。")
        case .person: L("点一下就换。以后随时能换人，也能换成你自己的图。")
        case .brain: L("聊天和写日记都靠它，选一个你已经有的就行。")
        case .coders: L("跑完了、等你点头时，她会叫你。只记项目文件夹名和状态，不看代码和对话。")
        case .you: L("只存在这台电脑上，聊天时会发给你选的模型。")
        case .ready: nil
        }
    }

    @ViewBuilder private var content: some View {
        switch model.step {
        case .hello: LanguageStep(controller: model.controller)
        case .person: PeopleStep(model: model)
        case .brain: BrainStep(model: model)
        case .coders: CodersStep(connector: model.connector)
        case .you: ProfileStep(model: model)
        case .ready: CheatSheet()
        }
    }
}

/// 选语言，点一下马上换
private struct LanguageStep: View {
    let controller: PetController

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text(L("语言 Language")).font(Theme.font(13, .semibold)).foregroundStyle(Theme.faint).padding(.leading, 4)
            option(L("跟随系统"), Language.automatic)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 9), count: 2), spacing: 9) {
                ForEach(Language.allCases, id: \.self) { option($0.ownName, $0.rawValue) }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(L("语言 Language"))
    }

    private func option(_ name: String, _ choice: String) -> some View {
        ChoiceCard(isSelected: controller.config.language == choice, padding: 14) { controller.updateConfig { $0.language = choice } } label: {
            Text(name).font(Theme.font(13, .bold))
        } trailing: { EmptyView() }
    }
}

private struct PeopleStep: View {
    let model: GuideModel

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 14) {
                ForEach(model.people) { pack in
                    let isHere = pack.id == model.controller.config.character
                    CharacterCard(portrait: model.settings.portrait(of: pack), name: model.settings.name(of: pack), tagline: pack.preset.tagline,
                                  accent: Theme.color(pack.preset.accent).map { Color(nsColor: $0) } ?? Theme.accent, isSelected: isHere, isOnDesk: isHere) { model.pick(pack.id) }
                }
            }
            // 留给卡片的影子，不然会被裁掉
            .padding(.vertical, 6)
            .padding(.horizontal, 4)
        }
        .padding(.horizontal, -4)
    }
}

private struct CodersStep: View {
    let connector: CoderConnector

    private var note: String {
        switch connector.source {
        case _ where connector.hasNone: L("没装这些也没关系，跳过就好。")
        case .found: ""
        case .notInstalled: L("先退出她，把「邻桌」拖进「应用程序」再打开，这里就能接上了。")
        case .missing: L("没找到插件文件，重新下载一次「邻桌」再试。")
        }
    }

    var body: some View {
        ScrollView { SettingsGroup(title: "", note: note) { ForEach(Coder.allCases) { CoderRow(coder: $0, connector: connector) { EmptyView() } } }.padding(4) }
            .scrollBounceBehavior(.basedOnSize)
            .padding(-4)
    }
}

private struct ProfileStep: View {
    @Bindable var model: GuideModel

    var body: some View {
        SettingsGroup(title: "") {
            SettingsField(title: L("名字")) { TextField(L("名字"), text: $model.name, prompt: Text(L("不填也行"))).paperField() }
            SettingsToggle(title: L("坐久了提醒我"), isOn: $model.remindsBreaks)
            SettingsToggle(title: L("每晚写日记"), note: L("每晚用一次模型"), isOn: $model.writesDiary)
        }
    }
}

/// 最后一页：几个常用动作的小抄
private struct CheatSheet: View {
    private var rows: [(gesture: String, effect: String)] {
        [
            (L("点一下"), L("打开聊天")), (L("按住拖动"), L("换个位置")), (L("拖到屏幕边"), L("藏起来，只露脑袋")),
            (L("右键"), L("换装、换人、打开设置")), (L("来回摸头"), L("哄她开心")),
        ]
    }

    var body: some View {
        SettingsGroup(title: "") {
            ForEach(rows, id: \.gesture) { row in
                HStack(spacing: 12) {
                    Text(row.gesture).font(Theme.font(12, .semibold)).foregroundStyle(Theme.deep).fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 10).padding(.vertical, 4).sunken(9).frame(width: 150, alignment: .leading)
                    Text(row.effect).font(Theme.font(13)).fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
