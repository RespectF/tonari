import AppKit
import PetCore

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var controller: PetController?
    private var windows: PetWindows?
    private var settings: SettingsWindow?
    private var termination: DispatchSourceSignal?

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !isAlreadyRunning else {
            let alert = NSAlert()
            alert.messageText = "她已经在桌面上了"
            alert.informativeText = "电脑里有两份「邻桌」，另一份正开着。想用这一份，先右键点她选「退出邻桌」，再打开。"
            NSApp.activate()
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths, peeker: FilePeeker.fromEnvironment ?? ScreenPeeker())
            let isFirstRun = controller.isFirstRun
            controller.loadConfig()
            guard let pack = controller.pack else { throw PetArt.MissingArt(folder: PetArt.charactersFolder) }
            let windows = PetWindows(controller: controller, art: try PetArt.load(from: pack.folder, outfit: controller.outfit))
            let settings = SettingsWindow(controller: controller)
            controller.onOpenSettings = { settings.show() }
            self.controller = controller
            self.windows = windows
            self.settings = settings
            installMainMenu()
            handleTerminationSignal()
            controller.start()
            windows.show()
            if isFirstRun { settings.show() }
        } catch {
            NSAlert(error: error).runModal()
            NSApp.terminate(nil)
        }
    }

    /// 自己编译的和下载的可以同时装着，但两个一起跑会抢同一份数据
    private var isAlreadyRunning: Bool {
        guard let id = Bundle.main.bundleIdentifier else { return false }
        return NSRunningApplication.runningApplications(withBundleIdentifier: id).contains { $0 != .current && !$0.isTerminated }
    }

    func applicationWillTerminate(_ notification: Notification) { controller?.stop() }

    /// 没有菜单栏的 App 也要有菜单，输入框里的复制、粘贴、全选，还有关窗口、开设置的快捷键才生效。
    private func installMainMenu() {
        let app = NSMenu()
        let settings = app.addItem(withTitle: "设置…", action: #selector(openSettings), keyEquivalent: ",")
        settings.target = self
        app.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = NSMenu(title: "编辑")
        edit.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let main = NSMenu()
        for menu in [app, edit] {
            let item = NSMenuItem()
            item.submenu = menu
            main.addItem(item)
        }
        NSApp.mainMenu = main
    }

    @objc private func openSettings() { settings?.show() }

    private func handleTerminationSignal() {
        signal(SIGTERM, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        source.setEventHandler { MainActor.assumeIsolated { NSApp.terminate(nil) } }
        source.resume()
        termination = source
    }
}
