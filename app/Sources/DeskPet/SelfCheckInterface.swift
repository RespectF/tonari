import AppKit
import PetCore

/// 界面自检：真的开窗口、换位置、断掉回复，看看每一步对不对。不调用真模型，用一个假的 claude 顶着。
extension SelfCheck {
    /// 收到“慢慢说”就说一半停住；`busy` 文件在就报错；其余回一句“好的”。
    private static let fakeBrain = #"""
    #!/bin/bash
    here="$(dirname "$0")"
    while IFS= read -r line; do
      if [ -e "$here/busy" ]; then echo '{"type":"result","is_error":true,"result":"服务器忙，等会儿再来"}'; continue; fi
      case "$line" in
        *慢慢说*) echo '{"type":"stream_event","event":{"type":"message_start"}}'
                 echo '{"type":"stream_event","event":{"delta":{"type":"text_delta","text":"先说一半"}}}' ;;
        *) echo '{"type":"result","result":"好的"}' ;;
      esac
    done
    """#

    /// 可以只跑其中几段：speech、places、replies、settings、guide
    static func interface(_ parts: [String]) {
        NSApplication.shared.setActivationPolicy(.accessory)
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let folder = paths.config.deletingLastPathComponent()
            let brain = folder.appending(path: "fake-claude")
            try fakeBrain.write(to: brain, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: brain.path)
            try? FileManager.default.removeItem(at: folder.appending(path: "busy"))

            let controller = PetController(paths: paths)
            controller.loadConfig()
            controller.idleTime = { 1 }
            let windows = PetWindows(controller: controller, art: try PetArt.load(from: PetArt.charactersFolder.appending(path: controller.config.character), outfit: controller.outfit))
            var next = controller.config
            next.changes[next.character] = CharacterChanges(brain: BrainConfig(kind: .claudeCode, model: "fake", path: brain.path))
            next.festivals = false
            next.language = Language.zhHans.rawValue
            try controller.apply(next)
            controller.clearHistory()
            controller.start()
            windows.show()
            func isAsked(_ part: String) -> Bool { parts.isEmpty || parts.contains(part) }
            if isAsked("speech") { checkSpeech(controller, windows: windows) }
            if isAsked("places") { checkPlaces(controller, windows: windows) }
            if isAsked("replies") { checkReplies(controller, busy: folder.appending(path: "busy")) }
            if isAsked("settings") { checkSettings(controller) }
            if isAsked("guide") { checkGuide(controller, brain: brain, folder: folder) }
            controller.stop()
            print("通过")
        } catch {
            fail(error.localizedDescription)
        }
    }

    static func expect(_ step: String, _ isExpected: Bool) {
        print("\(isExpected ? "✓" : "✗") \(step)")
        if !isExpected { fail(step) }
    }

    private static func bubble(_ windows: PetWindows) -> NSWindow? { NSApp.windows.first { $0 is FloatingPanel && $0 !== windows.sprite.window && !$0.ignoresMouseEvents && $0.isVisible } }

    private static func isSpeaking(_ controller: PetController) -> Bool { if case .speech = controller.bubble { true } else { false } }

    /// 出现、停住不收、人不在不收、自己收起、淡出途中又来新的
    private static func checkSpeech(_ controller: PetController, windows: PetWindows) {
        wait(0.6)
        expect("开场白气泡完全显示", isSpeaking(controller) && bubble(windows)?.alphaValue == 1)
        controller.holdSpeech(true)
        wait(12)
        expect("鼠标停在上面，过了时间也不收", isSpeaking(controller))
        controller.holdSpeech(false)
        controller.idleTime = { 600 }
        wait(8)
        expect("人不在，等你回来", isSpeaking(controller))
        controller.idleTime = { 1 }
        wait(9) { !isSpeaking(controller) }
        expect("回来看过后自己收起", !isSpeaking(controller))
        wait(0.5)
        expect("淡出后窗口收掉", bubble(windows) == nil)
        controller.openChat()
        controller.closeBubble()
        wait(0.05)
        controller.openChat()
        wait(0.6)
        let close = NSMenuItem(title: "", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        expect("⌘W 能用", (bubble(windows) as? FloatingPanel)?.validateMenuItem(close) == true)
        expect("淡出途中又打开，还在", bubble(windows)?.alphaValue == 1 && bubble(windows)?.contentView != nil)
        controller.closeBubble()
        wait(0.4)
    }

    /// 站在四个角和中间，大中小都不能被聊天窗挡住，窗口不能出屏幕
    private static func checkPlaces(_ controller: PetController, windows: PetWindows) {
        guard let pet = windows.sprite.window, let area = NSScreen.main?.visibleFrame else { fail("没有窗口") }
        let shots = ProcessInfo.processInfo.environment["DESKPET_SHOTS"]
        for (title, height) in PetConfig.sizes {
            controller.updateConfig { $0.height = height }
            wait(0.3)
            for (name, x, y) in [("左下", 0.0, 0.0), ("右下", 1.0, 0.0), ("中间", 0.5, 0.4), ("左上", 0.0, 1.0), ("右上", 1.0, 1.0)] {
                pet.setFrameOrigin(NSPoint(x: area.minX + (area.width - pet.frame.width) * x, y: area.minY + (area.height - pet.frame.height) * y))
                controller.openChat()
                wait(0.45)
                guard let chat = bubble(windows) else { fail("聊天窗没出来") }
                let paper = chat.frame.insetBy(dx: Theme.shadowMargin, dy: Theme.shadowMargin)
                // 头顶留的空白可以压住，人不行
                let overlap = paper.intersection(NSRect(x: pet.frame.minX, y: pet.frame.minY, width: pet.frame.width, height: pet.frame.height * 0.88))
                expect("\(title)号站\(name)：聊天窗在屏幕里、没挡住她", area.insetBy(dx: -1, dy: -1).contains(paper) && overlap.width * overlap.height < 60)
                if let shots { shoot(chat, to: "\(shots)/chat-\(height)-\(name).png") }
                controller.closeBubble()
                wait(0.2)
            }
        }
        controller.updateConfig { $0.height = 240 }
    }

    private static func checkReplies(_ controller: PetController, busy: URL) {
        controller.openChat()
        controller.typed = "写了一半"
        controller.closeBubble()
        controller.openChat()
        expect("没发出去的话还在", controller.typed == "写了一半")
        controller.typed = ""

        controller.send("慢慢说")
        wait(5) { controller.draft == "先说一半" }
        expect("说到一半", controller.isReplying && controller.draft == "先说一半")
        controller.stopReply()
        expect("停下来，说过的留着", !controller.isReplying && controller.history.messages.last?.text == "先说一半……")
        controller.send("在吗")
        wait(5) { !controller.isReplying }
        expect("停过之后照样能聊", controller.history.messages.last?.text == "好的" && controller.notice == nil)

        FileManager.default.createFile(atPath: busy.path, contents: nil)
        let before = controller.history.messages.count
        controller.send("帮我想个名字")
        wait(5) { !controller.isReplying }
        expect("出错有提示，能再试", controller.notice?.actions.contains(.retry) == true)
        try? FileManager.default.removeItem(at: busy)
        controller.retry()
        wait(5) { !controller.isReplying }
        expect("再试成功，问题不重复", controller.notice == nil && controller.history.messages.count == before + 2 && controller.history.messages.suffix(2).map(\.text) == ["帮我想个名字", "好的"])
        checkInterruptions(controller, busy: busy)
        checkAsks()
        controller.closeBubble()
        wait(0.3)
    }

    /// 半路断开、改设置、关窗，都不丢话也不留附件
    private static func checkInterruptions(_ controller: PetController, busy: URL) {
        func say(_ text: String) {
            controller.send(text)
            wait(5) { controller.draft == "先说一半" || !controller.isReplying }
        }
        say("慢慢说")
        controller.updateConfig { $0.tools.toggle() }
        expect("说到一半改设置，半句留着，能再试", !controller.isReplying && controller.history.messages.last?.text == "先说一半……" && controller.notice?.actions.contains(.retry) == true)
        let count = controller.history.messages.count
        controller.retry()
        wait(5) { controller.draft == "先说一半" }
        expect("再试时旧的半句去掉", controller.history.messages.count == count - 1)
        controller.stopReply()
        controller.updateConfig { $0.tools.toggle() }

        let file = busy.deletingLastPathComponent().appending(path: "note.txt")
        try? "三月交稿".write(to: file, atomically: true, encoding: .utf8)
        controller.take([.file(file)])
        controller.closeBubble()
        controller.openChat()
        wait(1)
        expect("读到一半关窗，文件不再冒出来", controller.desk.peek == nil && !controller.desk.isBusy)

        FileManager.default.createFile(atPath: busy.path, contents: nil)
        controller.take([.file(file)])
        wait(5) { controller.desk.peek != nil }
        say("看看这个")
        expect("带文件没发成，能再试", controller.notice?.actions.contains(.retry) == true)
        controller.closeBubble()
        controller.openChat()
        expect("关过窗，文件丢掉，不再给重试", controller.notice?.actions.contains(.retry) != true)
        try? FileManager.default.removeItem(at: busy)
        controller.dismissNotice()
    }

    /// 填错了要说，填对了马上用上，清空后不留
    private static func checkProfile(_ controller: PetController, model: SettingsModel) {
        model.clearProfile()
        model.saveProfile()
        (model.me.name, model.ageText) = ("阿远", "三十")
        expect("年龄填错不给存", model.isAgeWrong && !model.saveProfile() && controller.config.me.isEmpty)
        (model.ageText, model.me.about) = ("30 岁", String(repeating: "字", count: UserProfile.maxAbout + 1))
        expect("描述太长不悄悄截断", !model.saveProfile() && model.notice?.text.contains("多了 1 字") == true)
        model.me.about = "做产品的"
        expect("关窗前要提醒", model.hasEdits && !model.hasCharacterEdits)
        expect("填对了存上", model.saveEverything() && controller.config.me == UserProfile(name: "阿远", age: 30, about: "做产品的") && model.ageText == "30" && !model.hasEdits)
        let other = controller.packs.first { $0.id != controller.config.character }?.id ?? ""
        let first = controller.config.character
        controller.switchTo(other)
        expect("换了人还认得你", controller.config.me.name == "阿远")
        controller.switchTo(first)
        expect("重新读文件还在", (try? PetConfig.load(from: controller.paths.config))??.me.age == 30)
        model.clearProfile()
        expect("清空也算数", model.saveProfile() && controller.config.me.isEmpty)
    }

    /// 两张确认卡片一张一张来，后一张不顶掉前一张
    private static func checkAsks() {
        let host = ToolHost(runner: DryToolRunner())
        var shown: [ToolAsk] = []
        host.onAsk = { if let ask = $0 { shown.append(ask) } }
        var results: [Bool] = []
        for page in ["https://a.example.com", "https://b.example.com"] {
            Task { results.append(await host.run(name: "open_website", arguments: ["url": page], session: host.session).isError) }
        }
        wait(0.8)
        expect("先只出一张卡片", shown.count == 1 && results.isEmpty)
        host.answer(true, to: shown[0].id)
        wait(2) { shown.count == 2 }
        expect("答完才出第二张", shown.count == 2 && results == [false])
        host.answer(false, to: shown[1].id)
        wait(1) { results.count == 2 }
        expect("各答各的", results == [false, true])
    }

    /// 改了没存、改回去、记忆删了再撤销
    private static func checkSettings(_ controller: PetController) {
        let model = SettingsModel(controller: controller)
        expect("刚打开没有改动", !model.hasEdits)
        let name = model.draft.name
        model.draft.name = "阿克"
        expect("改了名字要提醒保存", model.hasEdits)
        model.draft.name = name
        expect("改回来就不提醒", !model.hasEdits)
        if let other = model.packs.first(where: { $0.id != model.selected }) { model.select(other.id) }
        expect("只是看看别人不算改动", !model.hasEdits)
        let first = controller.config.character
        model.select(first)
        model.draft.name = "阿克"
        if let other = model.packs.first(where: { $0.id != first }) { model.select(other.id) }
        expect("改了谁就说谁", model.editedNames == ["阿克"])
        expect("只存改动，不换人", model.save(isSwitching: false) && controller.config.character == first && controller.sheet.name == "阿克" && !model.hasEdits)
        model.select(first)
        model.draft.name = name
        model.save()

        checkProfile(controller, model: model)
        model.changeMemory { $0.cleared(at: Date()) }
        expect("记得上，重复的不收", model.add("对方不吃香菜") && !model.add("对方不吃香菜") && model.notice?.isError == true)
        guard let note = controller.memory.book.notes.last else { fail("没记上") }
        expect("太长的不收，变回原样", !model.rewrite(note, as: String(repeating: "长", count: 101)) && model.notice?.isError == true)
        expect("改得成", model.rewrite(note, as: "对方不吃葱") && controller.memory.book.notes.last?.text == "对方不吃葱")
        guard let latest = controller.memory.book.notes.last else { fail("记忆没了") }
        model.forget(latest)
        expect("忘掉了", controller.memory.book.notes.isEmpty && model.forgotten == latest)
        model.undoForget()
        expect("撤销后回来", controller.memory.book.notes.map(\.text) == ["对方不吃葱"] && model.forgotten == nil)

        let window = SettingsWindow(controller: controller)
        window.show()
        wait(0.8)
        guard let shown = NSApp.windows.first(where: { $0.title == "邻桌" }) else { fail("设置窗口没出来") }
        expect("设置窗口尺寸对", shown.frame.size == SettingsView.windowSize)
        if let shots = ProcessInfo.processInfo.environment["DESKPET_SHOTS"] { shoot(shown, to: "\(shots)/settings.png") }
        shown.performClose(nil)
        wait(0.3)
        expect("没有改动直接关掉，内容也放掉", !shown.isVisible && shown.contentView == nil)
        window.show()
        wait(0.3)
        expect("还能再打开", shown.isVisible && shown.contentView != nil)
        shown.performClose(nil)
    }
}
