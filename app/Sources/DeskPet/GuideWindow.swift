import AppKit
import PetCore
import SwiftUI

/// 新人引导的窗口。走完、跳过、关掉都算看过了，以后不再自动打开；没走完就退出程序的，下次接着引导。
@MainActor
final class GuideWindow: NSObject, NSWindowDelegate {
    private let controller: PetController
    private var window: NSWindow?
    /// 最小化了也算开着
    var isOpen: Bool { window.map { $0.isVisible || $0.isMiniaturized } == true }
    private var model: GuideModel?

    init(controller: PetController) { self.controller = controller }

    func show() {
        let window = window ?? makeWindow()
        self.window = window
        if !window.isVisible, !window.isMiniaturized {
            let model = GuideModel(controller: controller)
            // 按钮就在窗口里，等它按完再收
            model.onFinish = { [weak self] in Task { self?.window?.close() } }
            self.model = model
            let hosting = NSHostingView(rootView: GuideView(model: model))
            hosting.safeAreaRegions = []
            hosting.sizingOptions = []
            window.contentView = hosting
            window.setContentSize(GuideView.windowSize)
            window.center()
        }
        languageChanged()
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }

    func close() { if let window, window.isVisible { window.performClose(nil) } }

    func languageChanged() { window?.title = L("初次见面") }

    private func makeWindow() -> NSWindow {
        let window = NSWindow(contentRect: NSRect(origin: .zero, size: GuideView.windowSize), styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: .aqua)
        window.delegate = self
        return window
    }

    /// 点了红色按钮，当成跳过；窗口由 `onFinish` 去关。退出程序不会走到这里。
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        guard let model else { return true }
        // 正在打字的那一格先收下
        sender.makeFirstResponder(nil)
        model.finish(isDone: false)
        return false
    }

    func windowWillClose(_ notification: Notification) {
        window?.contentView = nil
        model = nil
    }
}
