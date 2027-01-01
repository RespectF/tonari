import AppKit
import PetCore

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var controller: PetController?
    private var windows: PetWindows?
    private var settings: SettingsWindow?
    private var guide: GuideWindow?
    private var termination: DispatchSourceSignal?

    func applicationDidFinishLaunching(_ notification: Notification) {
        LanguageTables.use((try? PetConfig.load(from: PetPaths.standard.config))?.language ?? Language.automatic)
        guard !isAlreadyRunning else {
            let alert = NSAlert()
            alert.messageText = L("她已经在桌面上了")
            alert.informativeText = L("电脑里有两份「邻桌」，另一份正开着。想用这一份，先右键点她选「退出邻桌」，再打开。")
            NSApp.activate()
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths, peeker: FilePeeker.fromEnvironment ?? ScreenPeeker())
            controller.loadConfig()
            guard let pack = controller.pack else { throw PetArt.MissingArt(folder: PetArt.charactersFolder) }
            let windows = PetWindows(controller: controller, art: try PetArt.load(from: pack.folder, outfit: controller.outfit))
            self.controller = controller
            self.windows = windows
            makeWindows(controller)
            installMainMenu()
            handleTerminationSignal()
            controller.start()
            windows.show()
            if !controller.config.guided { guide?.show() }
            startUpdates(controller)
        } catch {
            NSAlert(error: error).runModal()
            NSApp.terminate(nil)
        }
    }

    private func startUpdates(_ controller: PetController) {
        let updater = controller.updater
        updater.isOn = { [weak controller] in controller?.config.autoUpdate == true }
        updater.isFree = { [weak self, weak controller] in
            controller?.canLeave == true && self?.settings?.isOpen != true && self?.guide?.isOpen != true && !Updater.isScreenInUse
        }
        updater.quit = { NSApp.terminate(nil) }
        // 按钮就在设置窗里：没保存的先问一声，点了取消就不更新
        controller.onInstallUpdate = { [weak self, weak controller] in
            Task {
                guard self?.settings?.close() != false else { return }
                await updater.install()
                if let trouble = updater.trouble { controller?.say(trouble) }
            }
        }
        #if DEBUG
        // 自检时不等人走开
        if ProcessInfo.processInfo.environment["LINZHUO_UPDATE_FEED"] != nil { updater.isFree = { true } }
        #endif
        if updater.start() { controller.say(L("更新到 {version} 了", ["version": updater.current])) }
    }

    /// 设置和引导改的是同一份东西，一次只开一个
    private func makeWindows(_ controller: PetController) {
        let (settings, guide) = (SettingsWindow(controller: controller), GuideWindow(controller: controller))
        controller.onOpenSettings = {
            guide.close()
            settings.show()
        }
        // 按钮就在设置窗里，等它按完再收窗口
        controller.onOpenGuide = { Task { if settings.close() { guide.show() } } }
        controller.onLanguageChanged = { [weak self] in
            self?.installMainMenu()
            settings.languageChanged()
            guide.languageChanged()
        }
        (self.settings, self.guide) = (settings, guide)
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
        let settings = app.addItem(withTitle: L("设置…"), action: #selector(openSettings), keyEquivalent: ",")
        settings.target = self
        app.addItem(withTitle: L("关闭窗口"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = NSMenu(title: L("编辑"))
        edit.addItem(withTitle: L("撤销"), action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: L("重做"), action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(withTitle: L("剪切"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: L("复制"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: L("粘贴"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: L("全选"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let main = NSMenu()
        for menu in [app, edit] {
            let item = NSMenuItem()
            item.submenu = menu
            main.addItem(item)
        }
        NSApp.mainMenu = main
    }

    @objc private func openSettings() { controller?.onOpenSettings?() }

    private func handleTerminationSignal() {
        signal(SIGTERM, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        source.setEventHandler { MainActor.assumeIsolated { NSApp.terminate(nil) } }
        source.resume()
        termination = source
    }
}
