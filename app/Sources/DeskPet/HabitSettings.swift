import PetCore
import SwiftUI

/// 她平时怎么陪你：什么时候开口、能做什么、长多大、穿什么。改了马上生效。
struct HabitSettings: View {
    private static let breaks = [0, 25, 50, 90]

    let model: SettingsModel

    private var config: PetConfig { model.controller.config }

    var body: some View {
        SettingsPage(title: "日常", summary: "她平时怎么陪你。这里改了马上生效。") {
            SettingsGroup(title: "什么时候开口") {
                toggle("安静一会儿", "不主动说话，只在你点她时聊。你定的提醒到点还是会响。", \.quiet)
                SettingsRow(title: "久坐提醒", note: "连着用电脑多久，叫你起来走走。") {
                    Picker("久坐提醒", selection: Binding(get: { config.breakMinutes }, set: { minutes in model.change { $0.breakMinutes = minutes } })) {
                        ForEach(Set(Self.breaks + [config.breakMinutes]).sorted(), id: \.self) { Text($0 == 0 ? "不提醒" : "\($0) 分钟").tag($0) }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
                toggle("过节送祝福", "春节、中秋、圣诞这些日子，说句话放个特效。", \.festivals)
                toggle("每晚写日记", "10 点以后写一篇，会用一次模型。", \.diary)
            }
            SettingsGroup(title: "能做什么") {
                SettingsToggle(title: "动手帮忙", note: "打开 App、找文件、定提醒、记事。有影响的事会先问你。", isOn: Binding(get: { config.tools }, set: { isOn in model.change { $0.tools = isOn } }))
                toggle("知道我在用哪个 App", "只看名字和用了多久，不看内容，也不截屏。", \.appAwareness)
            }
            SettingsGroup(title: "样子") {
                SettingsRow(title: "大小") {
                    Picker("大小", selection: Binding(get: { config.height }, set: { height in model.change { $0.height = height } })) { ForEach(PetConfig.sizes, id: \.height) { Text($0.title).tag($0.height) } }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                        .fixedSize()
                }
                if !model.controller.closet.isEmpty {
                    SettingsRow(title: "换装", note: "自动会跟着节日、早晚和季节换。") {
                        Picker("换装", selection: Binding(get: { OutfitChoice(config.outfit).rawValue }, set: { model.controller.wear(OutfitChoice($0)) })) {
                            Text("自动").tag(OutfitChoice.auto.rawValue)
                            Text("平时那身").tag(OutfitChoice.usual.rawValue)
                            Divider()
                            ForEach(model.controller.closet, id: \.self) { Text($0.title).tag($0.rawValue) }
                        }
                        .labelsHidden()
                        .fixedSize()
                    }
                }
                toggle("没事时躲到屏幕边上", "一会儿没理她，就缩到右边只露个脑袋。也可以直接把她拖到边上。", \.autoHide)
            }
        }
    }

    private func toggle(_ title: String, _ note: String, _ key: WritableKeyPath<PetConfig, Bool>) -> some View {
        SettingsToggle(title: title, note: note, isOn: Binding(get: { config[keyPath: key] }, set: { isOn in model.change { $0[keyPath: key] = isOn } }))
    }
}
