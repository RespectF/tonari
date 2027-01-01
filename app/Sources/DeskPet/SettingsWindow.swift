import AppKit
import PetCore
import SwiftUI

/// 普通的设置窗口；关掉只是藏起来。
@MainActor
final class SettingsWindow: NSObject, NSWindowDelegate {
    private let controller: PetController
    private var window: NSWindow?
    /// 最小化了也算开着
    var isOpen: Bool { window.map { $0.isVisible || $0.isMiniaturized } == true }
    private var model: SettingsModel?

    init(controller: PetController) { self.controller = controller }

    func show() {
        let window = window ?? makeWindow()
        self.window = window
        // 每次重新打开都从当前设置开始
        if !window.isVisible, !window.isMiniaturized {
            let model = SettingsModel(controller: controller)
            self.model = model
            let hosting = NSHostingView(rootView: SettingsView(model: model))
            // 内容一直铺到标题栏下面，别让系统再加一截高度
            hosting.safeAreaRegions = []
            hosting.sizingOptions = []
            window.contentView = hosting
            window.setContentSize(SettingsView.windowSize)
        }
        languageChanged()
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }

    func languageChanged() { window?.title = L("邻桌") }

    /// 关掉设置窗；有改动没保存会先问，你点了取消就返回 false。
    func close() -> Bool {
        guard let window, window.isVisible else { return true }
        window.performClose(nil)
        return !window.isVisible
    }

    private func makeWindow() -> NSWindow {
        let window = NSWindow(contentRect: NSRect(origin: .zero, size: SettingsView.windowSize), styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: .aqua)
        window.delegate = self
        window.center()
        return window
    }

    /// 改了没保存就关，先问一声。只存改动，不会把正在看的那位换上桌。
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // 正在打字的那一格先收下
        sender.makeFirstResponder(nil)
        guard let model, model.hasEdits else { return true }
        let alert = NSAlert()
        let edited = (model.hasProfileEdits ? [L("关于我")] : []) + model.editedNames
        alert.messageText = L("{names}的改动还没保存", ["names": joinedPhrases(edited.map { L("「{name}」", ["name": $0]) })])
        alert.addButton(withTitle: L("保存"))
        alert.addButton(withTitle: L("取消"))
        alert.addButton(withTitle: L("不保存"))
        switch alert.runModal() {
        case .alertFirstButtonReturn: return model.saveEverything()
        case .alertThirdButtonReturn: return true
        default: return false
        }
    }

    /// 藏起来的窗口也要把内容放掉，不然里面定时刷新的还在跑。
    func windowWillClose(_ notification: Notification) {
        window?.contentView = nil
        // 接到一半的不要了
        model?.abilities.go(.list)
        model = nil
    }
}
