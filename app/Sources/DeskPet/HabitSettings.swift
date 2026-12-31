import PetCore
import SwiftUI

/// 选界面和她说话用的语言，选了马上换。除了“跟随系统”，都写各自的自称，看不懂现在这种语言的人也找得到。
struct LanguagePicker: View {
    let controller: PetController

    var body: some View {
        Picker(L("语言 Language"), selection: Binding(get: { controller.config.language }, set: { choice in controller.updateConfig { $0.language = choice } })) {
            Text(L("跟随系统")).tag(Language.automatic)
            Divider()
            ForEach(Language.allCases, id: \.self) { Text($0.ownName).tag($0.rawValue) }
        }
        .labelsHidden()
        .fixedSize()
    }
}

/// 她平时怎么陪你：什么时候开口、能做什么、长多大、穿什么。改了马上生效。
struct HabitSettings: View {
    private static let breaks = [0, 25, 50, 90]
    private static let dailyTasks = [3, 10, 30]

    let model: SettingsModel

    private var config: PetConfig { model.controller.config }

    var body: some View {
        SettingsPage(title: L("日常"), summary: L("她平时怎么陪你。这里改了马上生效。")) {
            SettingsGroup(title: "") {
                SettingsRow(title: L("语言 Language")) { LanguagePicker(controller: model.controller) }
            }
            SettingsGroup(title: L("什么时候开口")) {
                toggle(L("安静一会儿"), L("不主动说话，只在你点她时聊。你定的提醒到点还是会响"), \.quiet)
                SettingsRow(title: L("久坐提醒"), note: L("连着用电脑多久，叫你起来走走")) {
                    Picker(L("久坐提醒"), selection: Binding(get: { config.breakMinutes }, set: { minutes in model.change { $0.breakMinutes = minutes } })) {
                        ForEach(Set(Self.breaks + [config.breakMinutes]).sorted(), id: \.self) { Text($0 == 0 ? L("不提醒") : L("{count} 分钟", ["count": "\($0)"])).tag($0) }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
                toggle(L("过节送祝福"), L("春节、中秋、圣诞这些日子，说句话放个特效"), \.festivals)
                toggle(L("每晚写日记"), L("10 点以后写一篇，会用一次模型"), \.diary)
            }
            SettingsGroup(title: L("能做什么")) {
                SettingsToggle(title: L("动手帮忙"), note: L("打开应用、找文件、定提醒、记事。有影响的事会先问你"), isOn: Binding(get: { config.tools }, set: { isOn in model.change { $0.tools = isOn } }))
                if model.controller.tasks.isAvailable { background }
                toggle(L("知道我在用哪个 App"), L("只看名字和用了多久，不看内容，也不截屏"), \.appAwareness)
            }
            SettingsGroup(title: L("样子")) {
                SettingsRow(title: L("大小")) {
                    Picker(L("大小"), selection: Binding(get: { config.height }, set: { height in model.change { $0.height = height } })) { ForEach(PetConfig.sizes, id: \.height) { Text($0.title).tag($0.height) } }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                        .fixedSize()
                }
                if !model.controller.closet.isEmpty {
                    SettingsRow(title: L("换装"), note: L("自动会跟着节日、早晚和季节换")) {
                        Picker(L("换装"), selection: Binding(get: { OutfitChoice(config.outfit).rawValue }, set: { model.controller.wear(OutfitChoice($0)) })) {
                            Text(L("自动")).tag(OutfitChoice.auto.rawValue)
                            Text(L("平时那身")).tag(OutfitChoice.usual.rawValue)
                            Divider()
                            ForEach(model.controller.closet, id: \.self) { Text($0.title).tag($0.rawValue) }
                        }
                        .labelsHidden()
                        .fixedSize()
                    }
                }
                toggle(L("没事时躲到屏幕边上"), L("一会儿没理她，就缩到右边只露个脑袋。也可以直接把她拖到边上"), \.autoHide)
            }
            SettingsGroup(title: "") {
                SettingsRow(title: L("新人引导")) { Button(L("再看一遍")) { model.controller.onOpenGuide?() }.buttonStyle(SoftButtonStyle(size: 12)) }
            }
        }
    }

    @ViewBuilder private var background: some View {
        toggle(L("在后台办交代的事"), L("要好几步的事，她接下来慢慢办，办完告诉你。要留下东西的步骤会先问你"), \.tasks).disabled(!config.tools)
        if config.tools, config.tasks {
            SettingsRow(title: L("每天最多接几件"), note: L("每件最多用 30 次工具，都算你的模型额度")) {
                Picker(L("每天最多接几件"), selection: Binding(get: { config.tasksPerDay }, set: { count in model.change { $0.tasksPerDay = count } })) {
                    ForEach(Set(Self.dailyTasks + [config.tasksPerDay]).sorted(), id: \.self) { Text(L("{count} 件", ["count": "\($0)"])).tag($0) }
                }
                .labelsHidden()
                .fixedSize()
            }
        }
    }

    private func toggle(_ title: String, _ note: String, _ key: WritableKeyPath<PetConfig, Bool>) -> some View {
        SettingsToggle(title: title, note: note, isOn: Binding(get: { config[keyPath: key] }, set: { isOn in model.change { $0[keyPath: key] = isOn } }))
    }
}
