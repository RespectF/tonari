import AppKit
import PetCore

/// 新人引导和换语言的自检：真的开窗口，不调用真模型，也不运行真的 `connect.sh`。
extension SelfCheck {
    static func checkGuide(_ controller: PetController, brain: URL, folder: URL) {
        checkLanguages(controller)
        checkSteps(controller, brain: brain)
        checkConnector(in: folder)
        checkGuideWindow(controller)
    }

    /// 选了马上换，自带角色的名字跟着换，没说完的话不丢
    private static func checkLanguages(_ controller: PetController) {
        let model = SettingsModel(controller: controller)
        model.draft.look = "戴眼镜"
        var changed = 0
        let before = controller.onLanguageChanged
        controller.onLanguageChanged = { changed += 1 }
        controller.updateConfig { $0.language = "ja" }
        model.languageChanged()
        expect("换成日语马上生效", controller.language == .ja && Language.current == .ja && changed == 1)
        expect("没保存的改动还在，名字还是预设的", model.draft.look == "戴眼镜" && model.draft.name == controller.sheet.name && model.hasEdits)
        controller.updateConfig { $0.language = "zh-Hans" }
        expect("换得回来", controller.language == .zhHans && changed == 2 && (try? PetConfig.load(from: controller.paths.config))??.language == "zh-Hans")
        controller.onLanguageChanged = before
    }

    private static func checkSteps(_ controller: PetController, brain: URL) {
        controller.updateConfig { $0.guided = false }
        let first = controller.config.character
        let model = GuideModel(controller: controller)
        model.next()
        if let other = model.people.first(where: { $0.id != first }) {
            model.pick(other.id)
            expect("点一下就换人", controller.config.character == other.id && model.settings.selected == other.id)
        }
        model.pick(first)
        model.next()
        model.choose(.api)
        model.settings.draft.brain.baseURL = "没写完"
        model.next()
        expect("没填完的接口不存", controller.sheet.brain.kind == .claudeCode && model.step == .coders)
        model.back()
        model.choose(.claudeCode)
        model.settings.draft.brain.path = brain.path
        model.tryOut()
        expect("正在试", model.trial == .running)
        wait(8) { model.trial != .running }
        expect("试成了，她的话在气泡里，也存上了", model.trial == .connected && model.words == "好的" && controller.sheet.brain.path == brain.path)
        checkSwitching(controller, model)
        checkReaching(model)
        model.settings.draft.brain.path = "/no/such"
        model.brainChanged()
        model.tryOut()
        wait(8) { model.trial != .running }
        if case let .failed(reason) = model.trial { expect("没试成说原因", !reason.isEmpty) } else { fail("应该试不成") }
        model.settings.draft.brain.path = brain.path
        model.next()
        model.next()
        model.name = "阿远"
        model.remindsBreaks = false
        model.next()
        expect("名字和开关存上了", controller.config.me.name == "阿远" && controller.config.breakMinutes == 0 && model.isLast && !controller.config.guided)
        controller.closeBubble()
        model.next()
        if case let .speech(note) = controller.bubble { expect("走完她接一句", note.text == "安顿好了，阿远，以后请多关照") } else { fail("走完没说话") }
        expect("走完就不再引导", controller.config.guided)
        controller.updateConfig { $0.me = UserProfile() }
    }

    /// 点别的接法看看，不能弄丢原来能用的；试的时候改了主意，迟到的结果不要
    private static func checkSwitching(_ controller: PetController, _ model: GuideModel) {
        let saved = controller.sheet.brain
        model.tryOut()
        model.choose(.api)
        expect("试的时候换了接法，马上不算了", model.trial == .idle)
        model.settings.draft.brain = BrainConfig(kind: .api, model: "m", baseURL: "https://example.invalid/v1")
        wait(1.5)
        expect("迟到的结果不要，也不替你存", model.trial == .idle && controller.sheet.brain == saved)
        model.next()
        expect("没填密钥的接口不盖掉能用的", controller.sheet.brain == saved)
        model.back()
        expect("回来时刚才填的还在", model.brain.baseURL == "https://example.invalid/v1")
        model.settings.draft.brain.baseURL = "http://localhost:1/v1/"
        model.next()
        expect("本机的接口不用密钥，照存", controller.sheet.brain.kind == .api && controller.sheet.brain.baseURL == "http://localhost:1/v1")
        model.back()
        model.choose(.codex)
        model.choose(.api)
        expect("点开别的再点回来，填过的还在", model.brain == controller.sheet.brain)
        model.choose(.claudeCode)
        expect("原来那种也还在", model.brain == saved)
        model.next()
        model.back()
        expect("换回去也存上了", controller.sheet.brain == saved)
    }

    /// 没填模型名也能测：先看地址和密钥通不通。假服务只会给模型列表，不会聊天
    private static func checkReaching(_ model: GuideModel) {
        let folder = FileManager.default.temporaryDirectory.appending(path: "linzhuo-models-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        for (name, body) in [("two", #"{"data":[{"id":"a"},{"id":"b"}]}"#), ("one", #"{"data":[{"id":"only"}]}"#), ("none", #"{"data":[]}"#)] {
            try? FileManager.default.createDirectory(at: folder.appending(path: name), withIntermediateDirectories: true)
            try? body.write(to: folder.appending(path: "\(name)/models"), atomically: true, encoding: .utf8)
        }
        let port = 48_731, server = Process()
        server.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        server.arguments = ["-I", "-m", "http.server", "\(port)", "--bind", "127.0.0.1", "--directory", folder.path]
        (server.standardOutput, server.standardError) = (FileHandle.nullDevice, FileHandle.nullDevice)
        do { try server.run() } catch { fail("假服务没起来：\(error)") }
        defer { server.terminate() }
        wait(1.5)
        func test(_ address: String) -> GuideModel.Trial {
            model.settings.draft.brain = BrainConfig(kind: .api, baseURL: address)
            model.brainChanged()
            model.tryOut()
            wait(8) { model.trial != .running }
            return model.trial
        }
        model.choose(.api)
        expect("没填密钥就说先填密钥", test("https://example.invalid/v1") == .failed("先填上密钥，再测试"))
        if case let .failed(reason) = test("") { expect("没填地址就说地址不对", reason.hasPrefix("接口地址不对")) } else { fail("没填地址不该通") }
        expect("没填模型名：能连上，列出来给你选", test("http://127.0.0.1:\(port)/two") == .reached(2) && model.settings.models == ["a", "b"])
        expect("一个模型都没有就让你手动填", test("http://127.0.0.1:\(port)/none") == .failed("这个接口没有给出模型列表，手动填一下"))
        if case .failed = test("http://127.0.0.1:\(port)/one") { expect("只有一个模型就直接用它试", model.brain.model == "only") } else { fail("假服务不会聊天，不该连上") }
        model.choose(.claudeCode)
    }

    /// 用假的 `connect.sh` 试成和不成；找不到插件时点了也没反应
    private static func checkConnector(in folder: URL) {
        let scripts = folder.appending(path: "fake-plugin/scripts")
        try? FileManager.default.createDirectory(at: scripts, withIntermediateDirectories: true)
        try? #"[ "$1" = claude ] && { sleep 0.3; exit 0; }; printf '没找到 codex 命令\nNo codex\n' >&2; exit 1"#.write(to: scripts.appending(path: "connect.sh"), atomically: true, encoding: .utf8)
        let connector = CoderConnector(place: CoderPlace(home: folder), source: .found(folder.appending(path: "fake-plugin").path))
        connector.refresh()
        connector.connect(.claude)
        connector.connect(.codex)
        expect("点了马上有反应", connector.state(of: .claude) == .connecting)
        wait(8) { connector.state(of: .claude) != .connecting && connector.state(of: .codex) != .connecting }
        expect("接成了说什么时候生效", connector.state(of: .claude) == .done(Coder.claude.success))
        expect("没接成说脚本给的原因", connector.state(of: .codex) == .failed("没找到 codex 命令"))
        connector.refresh()
        expect("刷新不盖掉刚才的结果", connector.state(of: .codex) == .failed("没找到 codex 命令"))
        let broken = CoderConnector(source: .missing)
        broken.connect(.claude)
        expect("没有插件文件就不动", broken.state(of: .claude) == .missing)
    }

    private static func checkGuideWindow(_ controller: PetController) {
        controller.updateConfig { $0.guided = false }
        let guide = GuideWindow(controller: controller)
        guide.show()
        wait(0.8)
        guard let shown = NSApp.windows.first(where: { $0.title == L("初次见面") && $0.isVisible }) else { fail("引导窗没出来") }
        expect("引导窗尺寸对", shown.frame.size == GuideView.windowSize)
        if let shots = ProcessInfo.processInfo.environment["DESKPET_SHOTS"] { shoot(shown, to: "\(shots)/guide.png") }
        controller.updateConfig { $0.language = "en" }
        guide.languageChanged()
        wait(0.4)
        expect("换语言时窗口还在", shown.isVisible && controller.language == .en)
        controller.updateConfig { $0.language = "zh-Hans" }
        wait(0.2)
        guide.close()
        wait(0.4)
        expect("关掉也算看过，内容放掉", controller.config.guided && !shown.isVisible && shown.contentView == nil)
        guide.show()
        wait(0.3)
        expect("还能再看一遍", shown.isVisible && shown.contentView != nil)
        guide.close()
        wait(0.4)
    }
}
