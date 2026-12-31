import PetCore
import SwiftUI

/// 你是谁：名字、年龄、描述，都可以不填。
struct ProfileSettings: View {
    @Bindable var model: SettingsModel

    var body: some View {
        VStack(spacing: 0) {
            SettingsPage(title: L("关于我"), summary: L("让她们知道你是谁，几个角色共用。都可以不填，填了更像在跟你说话。")) {
                SettingsGroup(title: "", note: L("只存在本机。聊天、写日记、整理记忆、主动问你时会发给当前选的模型，别写密码、证件号这类东西。")) {
                    SettingsField(title: L("名字")) { TextField(L("名字"), text: $model.me.name, prompt: Text(L("她该怎么叫你"))).paperField() }
                    SettingsField(title: L("年龄")) {
                        TextField(L("年龄"), text: $model.ageText, prompt: Text(L("例如 30"))).paperField().frame(width: 96)
                        if model.isAgeWrong { Text(L("填 1 到 120 的整数")).font(Theme.font(11, .medium)).foregroundStyle(Theme.danger) }
                        Spacer(minLength: 0)
                    }
                    SettingsField(title: L("描述")) {
                        VStack(alignment: .trailing, spacing: 5) {
                            TextField(L("描述"), text: $model.me.about, prompt: Text(L("做什么的、喜欢什么、希望她怎么跟你相处。例如：做产品的，养了只猫叫年糕，说话直接点就好")), axis: .vertical).lineLimit(5...10).paperField()
                            Text("\(model.me.about.count) / \(UserProfile.maxAbout)").font(Theme.font(10.5)).monospacedDigit()
                                .foregroundStyle(model.me.about.count > UserProfile.maxAbout ? Theme.danger : Theme.faint)
                        }
                    }
                }
            }
            footer
        }
    }

    private var footer: some View {
        SettingsFooter(notice: model.notice) {
            Button(L("清空")) { model.clearProfile() }.disabled(model.isProfileBlank)
            Spacer()
            if model.hasProfileEdits { Text(L("改动还没保存")).font(Theme.font(11)).foregroundStyle(Theme.faint) }
            Button(L("保存")) { model.saveProfile() }
                .buttonStyle(PrimaryButtonStyle(size: 12))
                .keyboardShortcut(.defaultAction)
                .disabled(!model.hasProfileEdits)
        }
    }
}
