import AppKit
import PetCore
import SwiftUI

/// 「日常」里的「更新」：开关，现在是哪一版、更新到哪一步了
struct UpdateSettings: View {
    let updater: Updater
    let isOn: Binding<Bool>
    let install: () -> Void

    var body: some View {
        SettingsGroup(title: L("更新")) {
            if updater.obstacle == nil { SettingsToggle(title: L("自动更新"), note: L("有新版就下好，趁你不用电脑时换上"), isOn: isOn) }
            SettingsRow(title: L("当前版本 {version}", ["version": updater.current]), note: updater.trouble ?? words) { button.buttonStyle(SoftButtonStyle(size: 12)) }
        }
    }

    private var words: String {
        let version = ["version": updater.release?.version ?? ""]
        return switch (updater.obstacle, updater.phase) {
        case (.ownBuild, _): L("自行构建的版本不支持自动更新")
        case (.translocated, _): L("移到「应用程序」后才能自动更新")
        case (.noAccess, _): L("没有替换应用的权限，请手动下载新版本")
        case (_, .idle): updater.isLatest ? L("已是最新版") : ""
        case (_, .checking): L("正在检查…")
        case (_, .loading): L("正在下载 {version}，{percent}%", version.merging(["percent": "\(updater.percent)"]) { $1 })
        case (_, .ready): updater.willInstall ? L("{version} 已下好，等你不用电脑时换上", version) : L("{version} 已下好", version)
        case (_, .installing): L("正在更新…")
        }
    }

    @ViewBuilder private var button: some View {
        if updater.obstacle != nil {
            Button(L("打开发布页")) { NSWorkspace.shared.open(AppRelease.page) }
        } else if updater.phase == .ready {
            Button(L("现在更新")) { install() }
        } else {
            Button(L("检查更新")) { Task { await updater.check() } }.disabled(updater.phase != .idle)
        }
    }
}
