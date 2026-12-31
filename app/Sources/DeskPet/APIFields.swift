import PetCore
import SwiftUI

/// 自己的模型 API 要填的几行：地址、密钥、模型。设置和新人引导共用。
struct APIFields: View {
    @Bindable var model: SettingsModel
    /// 地址旁边带不带「常用」；引导里另有一行选服务商，就不用了
    var hasShortcuts = true

    var body: some View {
        SettingsField(title: L("接口地址")) {
            TextField(L("接口地址"), text: $model.draft.brain.baseURL, prompt: Text(verbatim: "https://api.deepseek.com/v1"))
                .paperField()
                .onChange(of: model.draft.brain.baseURL) { model.addressChanged(from: $0, to: $1) }
            if hasShortcuts { pick(L("常用")) { ForEach(APIChat.providers, id: \.baseURL) { item in Button(item.name) { model.draft.brain.baseURL = item.baseURL } } } }
        }
        SettingsField(title: L("密钥")) {
            SecureField(L("密钥"), text: $model.newKey, prompt: Text(model.hasKey ? L("已存在钥匙串里，重新填会覆盖") : L("粘贴你的 API key"))).paperField()
            if model.hasKey { Button(L("删除"), role: .destructive) { model.removeKey() }.buttonStyle(SoftButtonStyle()) }
        }
        SettingsField(title: L("模型")) {
            TextField(L("模型"), text: $model.draft.brain.model, prompt: Text(L("模型名"))).paperField()
            if model.models.isEmpty { Button(L("读取列表")) { model.fetchModels() }.buttonStyle(SoftButtonStyle()).disabled(model.isBusy) } else {
                pick(L("选一个")) { ForEach(model.models, id: \.self) { id in Button(id) { model.draft.brain.model = id } } }
            }
        }
    }

    private func pick(_ title: String, @ViewBuilder items: () -> some View) -> some View {
        Menu(title, content: items).menuStyle(.button).buttonStyle(SoftButtonStyle()).fixedSize()
    }
}
