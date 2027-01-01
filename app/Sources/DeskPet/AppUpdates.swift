import AppKit
import IOKit.pwr_mgt
import PetCore

extension Updater {
    static func make(paths: PetPaths) -> Updater {
        let info = Bundle.main.infoDictionary
        let swap = AppSwap(app: Bundle.main.bundleURL, identifier: Bundle.main.bundleIdentifier ?? "")
        // 在本机用源码编译的也是同一张证书，换成发布版会丢掉没发布的改动
        let obstacle = info?["LinzhuoSource"] == nil ? swap.obstacle : .ownBuild
        return Updater(version: info?["CFBundleShortVersionString"] as? String ?? "", obstacle: obstacle, shelf: UpdateShelf(folder: paths.updates), work: source(swap), log: Log.note)
    }

    private static func source(_ swap: AppSwap) -> UpdateSource {
        #if DEBUG
        // 自检时从本机的假 GitHub 更新；正式版里没有这个口子
        if let feed = ProcessInfo.processInfo.environment["LINZHUO_UPDATE_FEED"], let latest = URL(string: feed + "latest.json") { return UpdateSource(swap: swap, latest: latest, downloads: feed) }
        #endif
        return UpdateSource(swap: swap)
    }

    /// 有程序不让屏幕熄灭：在看片、开会、讲演示，不算走开
    static var isScreenInUse: Bool {
        var list: Unmanaged<CFDictionary>?
        guard IOPMCopyAssertionsStatus(&list) == kIOReturnSuccess, let levels = list?.takeRetainedValue() as? [String: Int] else { return false }
        return [kIOPMAssertPreventUserIdleDisplaySleep, kIOPMAssertionTypeNoDisplaySleep].contains { levels[$0, default: 0] > 0 }
    }
}
