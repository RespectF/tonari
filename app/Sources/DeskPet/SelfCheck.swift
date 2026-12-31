import AppKit
import PetCore

/// 开发自检。只在调试版里有：正式版要是也能从命令行替你点头，本机别的程序就能借她动手。
@MainActor
enum SelfCheck {
    /// 不带这些参数就返回 false，照常启动。
    nonisolated static func runIfAsked(_ arguments: [String]) -> Bool {
        #if DEBUG
        let known = ["--snapshot", "--say", "--write-diary", "--add-character", "--read", "--festival", "--care", "--midnight", "--shake", "--ui", "--core", "--task"]
        guard let flag = arguments.firstIndex(where: known.contains) else { return false }
        let rest = Array(arguments[(flag + 1)...])
        MainActor.assumeIsolated {
            // 会写数据的都要用临时目录，免得动到真的聊天和记忆
            if arguments[flag] != "--read", ProcessInfo.processInfo.environment["DESKPET_HOME"] == nil { fail("先用 DESKPET_HOME 指定一个临时目录") }
            switch (arguments[flag], rest.first) {
            case let ("--snapshot", folder?): Snapshot.run(to: URL(fileURLWithPath: folder), language: rest.dropFirst().first ?? Language.zhHans.rawValue)
            case ("--say", _?): converse(rest)
            case ("--write-diary", _): writeDiary()
            case let ("--add-character", image?): addCharacter(image: image)
            case ("--read", _?): read(rest)
            case ("--festival", _?): celebrate(rest)
            case ("--care", _): care()
            case ("--midnight", _): midnight()
            case ("--shake", _): shake()
            case ("--ui", _): interface(rest)
            case let ("--core", app?): watchCore(in: app)
            case ("--task", _?): handOver(rest)
            default: fail("缺参数")
            }
        }
        return true
        #else
        return false
        #endif
    }

    static func wait(_ seconds: Double, until isDone: () -> Bool = { false }) {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end, !isDone() { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
    }

    static func fail(_ reason: String) -> Never {
        print("没通过：\(reason)")
        exit(1)
    }

    /// 用一个打好的 App 里的核心，等电脑真的睡一次再醒来，看核心还在不在。醒来 45 秒后自己结束。
    static func watchCore(in path: String) {
        NSApplication.shared.setActivationPolicy(.prohibited)
        let paths = PetPaths.standard
        guard let app = Bundle(path: path), (try? paths.prepare()) != nil else { fail("打不开 \(path)") }
        let core = SharedCore(app: app, folder: paths.coreHome, talk: CoreTalk { ["folder": .string(paths.tasks.path), "perDay": .integer(1)] })
        var isAwake = false
        let observer = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in MainActor.assumeIsolated { isAwake = true } }
        core.start()
        print("看着核心，等电脑睡一次")
        while !isAwake { wait(1) { isAwake } }
        wait(45)
        NSWorkspace.shared.notificationCenter.removeObserver(observer)
        core.stop()
        print("看完了")
    }

    static func writeDiary() {
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths)
            controller.loadConfig()
            let diary = controller.diary
            diary.load()
            print("设定：\(controller.sheet.brain.model)，已有 \(diary.entries.count) 篇")
            repeat {
                diary.everySecond(now: Date(), idleSeconds: 999, app: nil, isOn: true, sheet: controller.sheet, me: controller.config.me, history: controller.history)
                wait(120) { !diary.isWriting }
                if let reason = diary.lastFailure { fail(reason) }
            } while diary.hasDue
            for entry in diary.entries { print("—— \(DiaryClock.title(of: entry.day))（\(entry.text.count) 字）\n\(entry.text)") }
            diary.stop()
            let memory = controller.memory
            memory.load()
            memory.everySecond(now: Date(), character: controller.config.character, history: controller.history, me: controller.config.me, brain: controller.sheet.brain, isNight: true)
            wait(120) { !memory.isTidying }
            if let reason = memory.lastFailure { fail(reason) }
            print("—— 记忆\n" + memory.book.lines.joined(separator: "\n"))
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// 把一张图做成新形象，走和设置窗口一样的流程。
    static func addCharacter(image: String) {
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let id = try CharacterMaker.create(name: "测试", image: URL(fileURLWithPath: image), brain: BrainConfig(), in: paths.characters)
            let art = try PetArt.load(from: paths.characters.appending(path: id))
            let stand = art.images[.stand]
            print("做好了 \(id)，\(stand?.width ?? 0)×\(stand?.height ?? 0)，角色数 \(CharacterStore.load(builtIn: PetArt.charactersFolder, custom: paths.characters).count)")
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// 假装跨年夜还没睡：先自己躲到边上，零点要出来放烟花，祝福说完了才催睡觉。
    static func midnight() {
        NSApplication.shared.setActivationPolicy(.accessory)
        UserDefaults.standard.removeObject(forKey: "greetedFestival")
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            guard let start = Calendar.civil.date(from: DateComponents(year: 2026, month: 12, day: 31, hour: 23, minute: 59, second: 28)) else { fail("造不出时间") }
            let (controller, began) = (PetController(paths: paths), Date())
            controller.clock = { start.addingTimeInterval(Date().timeIntervalSince(began)) }
            controller.idleTime = { 1 }
            controller.loadConfig()
            let windows = PetWindows(controller: controller, art: try PetArt.load(from: PetArt.charactersFolder.appending(path: controller.config.character), outfit: controller.outfit))
            controller.start()
            windows.show()
            func bubble() -> String { if case let .speech(note) = controller.bubble { note.text } else { "" } }
            func show() -> NSWindow? { NSApp.windows.first { $0.ignoresMouseEvents && $0.isVisible } }
            print("23:59 穿着\(controller.outfit?.title ?? "平时那身")")
            wait(31.5)
            print("零点前：\(controller.isDocked ? "躲在边上" : "站着")")
            wait(5) { show() != nil }
            guard let effect = show(), let pet = windows.sprite.window else { fail("零点没放烟花") }
            print("零点：「\(bubble())」")
            guard effect.frame.contains(NSPoint(x: pet.frame.midX, y: pet.frame.midY)), !controller.isDocked else { fail("烟花不在她身边") }
            let greeting = bubble()
            wait(10)
            guard !greeting.isEmpty, bubble() == greeting else { fail("祝福被盖掉了：\(bubble())") }
            wait(9) { bubble() != greeting && !bubble().isEmpty }
            print("说完之后：「\(bubble())」")
            controller.stop()
            print("通过")
        } catch {
            fail(error.localizedDescription)
        }
    }

    static func care() {
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let now = Date()
            let (day, hour) = (now.addingTimeInterval(-3600), Calendar.civil.component(.hour, from: now.addingTimeInterval(-3600)))
            try FollowUpBook().adding("给老板演示新版本，对方很紧张", day: DiaryClock.day(of: day), hour: hour, now: now.addingTimeInterval(-86400)).book.save(to: paths.followUps)
            let controller = PetController(paths: paths)
            controller.loadConfig()
            controller.care.load()
            controller.care.askIfDue(now: now, sheet: controller.sheet, me: controller.config.me, memories: [])
            wait(60) { !controller.care.isAsking }
            if controller.bubble != .hidden || controller.care.book.items.isEmpty { fail("话写好就直接弹了，没等有空") }
            controller.care.askIfDue(now: now, sheet: controller.sheet, me: controller.config.me, memories: [])
            guard case let .speech(note) = controller.bubble, controller.history.messages.last?.text == note.text else { fail("没有开口") }
            print("\(controller.sheet.name)主动说：\(note.text)")
            if !controller.care.book.items.isEmpty || controller.care.book.due(at: now) != nil { fail("问过了还留着") }
            controller.stop()
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// 走和拖放一样的剪贴板通道。
    static func read(_ paths: [String]) {
        for path in paths {
            let board = NSPasteboard(name: NSPasteboard.Name("linzhuo-check-\(ProcessInfo.processInfo.processIdentifier)"))
            defer { board.releaseGlobally() }
            board.clearContents()
            board.writeObjects([URL(fileURLWithPath: path).absoluteURL as NSURL])
            guard let item = DroppedItem.from(board).first else { fail("剪贴板里没有文件：\(path)") }
            do {
                let peek = try FileReader.read(item)
                let content = peek.text.map { "文字 \($0.count) 字：\($0.prefix(40).replacingOccurrences(of: "\n", with: "⏎"))" }
                    ?? peek.image.map { "图片 \($0.width)×\($0.height)，\((peek.jpeg?.count ?? 0) / 1024) KB" } ?? "空"
                print("✓ \(peek.label)｜\(peek.note ?? "")｜\(content)")
            } catch { print("✗ \(error.localizedDescription)") }
        }
    }

    static func celebrate(_ names: [String]) {
        NSApplication.shared.setActivationPolicy(.accessory)
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths)
            controller.loadConfig()
            let windows = PetWindows(controller: controller, art: try PetArt.load(from: PetArt.charactersFolder.appending(path: controller.config.character), outfit: controller.outfit))
            controller.start()
            windows.show()
            wait(0.5)
            for name in names {
                guard let festival = Festival(rawValue: name) else { fail("没有这个节：\(name)") }
                controller.celebrate(festival)
                if let shots = ProcessInfo.processInfo.environment["DESKPET_SHOTS"] {
                    for index in 1...8 {
                        wait(0.35)
                        if let show = NSApp.windows.first(where: { $0.ignoresMouseEvents && $0.isVisible }) { shoot(show, to: "\(shots)/\(name)-\(index).png") }
                    }
                }
                wait(1)
                let show = NSApp.windows.first { $0.ignoresMouseEvents && $0.isVisible }
                print("\(festival.name)：\(show == nil ? "没有特效" : "特效 \(Int(show?.frame.width ?? 0))×\(Int(show?.frame.height ?? 0))")，表情 \(controller.look.mood.rawValue)")
            }
            wait(12)
            print("放完后窗口收掉：\(NSApp.windows.contains { $0.ignoresMouseEvents && $0.isVisible } ? "没有" : "是")")
            controller.stop()
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// 逐套换上，图要跟着变；固定一套后不会被自动换掉。
    private static func checkOutfits(_ controller: PetController, windows: PetWindows, report: (String, Bool) -> Void) {
        let before = controller.config.outfit
        for outfit in controller.closet {
            controller.wear(.fixed(outfit))
            wait(1.2)
            report("换上\(outfit.title)", controller.outfit == outfit && controller.config.outfit == outfit.rawValue && windows.sprite.touches(NSPoint(x: windows.sprite.bounds.midX, y: windows.sprite.bounds.height * 0.45)))
        }
        controller.wear(.usual)
        report("换回平时那身", controller.outfit == nil)
        controller.wear(OutfitChoice(before))
    }

    static func shake() {
        NSApplication.shared.setActivationPolicy(.accessory)
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths)
            controller.loadConfig()
            let windows = PetWindows(controller: controller, art: try PetArt.load(from: PetArt.charactersFolder.appending(path: controller.config.character), outfit: controller.outfit))
            controller.start()
            windows.show()
            let sprite = windows.sprite
            func report(_ step: String, _ isExpected: Bool) {
                let bubble = if case let .speech(note) = controller.bubble { "「\(note.text)」" } else { "" }
                print("\(step)：\(controller.look.mood.rawValue) \(bubble)")
                if !isExpected { fail(step) }
            }
            func stroke() {
                for _ in 0..<30 { if let event = moveEvent(dx: 12) { sprite.mouseMoved(with: event) } }
                wait(0.3)
            }
            wait(0.5)
            let rest = sprite.window?.frame.origin ?? .zero
            var mouse = NSPoint(x: rest.x + 60, y: rest.y + 100)
            sprite.pointer = { mouse }
            guard let click = moveEvent(dx: 0) else { fail("造不出鼠标事件") }
            sprite.mouseDown(with: click)
            for index in 0..<4 {
                mouse.x -= 30
                sprite.mouseDragged(with: click)
                wait(0.1)
                if index == 3 { report("正常挪动", controller.look.mood == .dragged) }
            }
            for index in 0..<12 {
                mouse.x += index % 2 == 0 ? 120 : -120
                sprite.mouseDragged(with: click)
                wait(0.12)
            }
            report("来回甩", controller.look.mood == .dizzy)
            sprite.mouseUp(with: click)
            wait(1.5)
            report("松手 1.5 秒", controller.look.mood == .dizzy)
            wait(2.5)
            report("再过 2.5 秒", controller.look.mood == .angry && controller.bubble != .hidden)
            stroke()
            report("摸第一下", controller.look.mood == .angry)
            wait(1)
            stroke()
            report("摸第二下", controller.look.mood == .sulking)
            wait(1)
            stroke()
            report("摸第三下", controller.look.mood == .petted)
            checkSwitching(controller, windows: windows, report: report)
            checkOutfits(controller, windows: windows, report: report)
            sprite.pointer = { mouse }
            checkEdges(controller, windows: windows, report: report) { target in
                let start = NSPoint(x: sprite.window?.frame.midX ?? 0, y: (sprite.window?.frame.minY ?? 0) + 60)
                mouse = start
                sprite.mouseDown(with: click)
                for step in 1...10 {
                    mouse = NSPoint(x: start.x + (target - start.x) * Double(step) / 10, y: start.y)
                    sprite.mouseDragged(with: click)
                    wait(0.03)
                }
                sprite.mouseUp(with: click)
            }
            checkPointer(sprite)
            controller.stop()
            print("通过")
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// 生气时换人：新来的不该接着生气，也不该看到别人的聊天。
    private static func checkSwitching(_ controller: PetController, windows: PetWindows, report: (String, Bool) -> Void) {
        let first = controller.config.character
        controller.shaken()
        wait(3)
        report("又晃一次", controller.look.mood == .angry)
        for pack in controller.packs where pack.id != first {
            controller.switchTo(pack.id)
            wait(0.4)
            report("换成\(controller.sheet.name)", controller.config.character == pack.id && controller.look.mood == .idle && controller.history.messages.isEmpty
                && (windows.sprite.window?.isVisible ?? false))
        }
        controller.switchTo(first)
        wait(0.4)
        report("换回\(controller.sheet.name)", controller.config.character == first && controller.look.mood == .idle)
    }

    /// 拖到两边都要马上藏好，有话说时出来，说完自己回去；拖出来就恢复站着。
    private static func checkEdges(_ controller: PetController, windows: PetWindows, report: (String, Bool) -> Void, dragTo: (Double) -> Void) {
        guard let window = windows.sprite.window, let screen = NSScreen.main else { fail("没有窗口") }
        let area = screen.visibleFrame
        let shots = ProcessInfo.processInfo.environment["DESKPET_SHOTS"]
        func isHidden(_ edge: DockEdge) -> Bool {
            controller.isDocked && abs((edge == .left ? window.frame.minX - area.minX : window.frame.maxX - area.maxX)) < 1 && window.frame.height < 200
        }
        // 关掉自动躲藏，也要能亲手藏
        controller.updateConfig { $0.autoHide = false }
        for (edge, target, name) in [(DockEdge.right, screen.frame.maxX - 1, "右"), (.left, screen.frame.minX, "左")] {
            wait(0.3)
            dragTo(target)
            wait(0.6)
            report("拖到\(name)边", isHidden(edge))
            if let shots { shoot(window, to: "\(shots)/\(name).png") }
            controller.openChat()
            wait(0.5)
            report("在\(name)边点开聊天", !controller.isDocked && window.frame.height > 200 && area.contains(window.frame))
            controller.closeBubble()
            wait(4)
            report("关掉聊天后回\(name)边", isHidden(edge))
        }
        dragTo(area.midX)
        wait(4)
        report("拖回中间", !controller.isDocked && abs(window.frame.midX - area.midX) < 120)
    }

    static func shoot(_ window: NSWindow, to path: String) {
        let task = Process()
        task.executableURL = URL(filePath: "/usr/sbin/screencapture")
        task.arguments = ["-x", "-o", "-l\(window.windowNumber)", path]
        try? task.run()
        task.waitUntilExit()
    }

    /// 把她挪到真鼠标下面看一眼指针，不动鼠标本身。
    private static func checkPointer(_ sprite: PetSpriteView) {
        guard let window = sprite.window else { fail("没有窗口") }
        let size = window.frame.size
        guard sprite.touches(NSPoint(x: size.width / 2, y: size.height * 0.45)), !sprite.touches(NSPoint(x: 3, y: size.height - 3)) else { fail("分不清碰没碰到她") }
        NSApp.finishLaunching()
        func pump(_ seconds: Double) {
            let end = Date().addingTimeInterval(seconds)
            while Date() < end {
                if let event = NSApp.nextEvent(matching: .any, until: Date().addingTimeInterval(0.02), inMode: .default, dequeue: true) { NSApp.sendEvent(event) }
            }
        }
        sprite.pointer = { NSEvent.mouseLocation }
        let mouse = NSEvent.mouseLocation
        window.setFrameOrigin(NSPoint(x: mouse.x - size.width / 2, y: mouse.y - size.height * 0.45))
        // 鼠标底下可能正开着别的浮窗，比如正式版的聊天窗
        window.orderFrontRegardless()
        pump(0.6)
        let hand = NSCursor.pointingHand
        let isHand = NSCursor.currentSystem.map { $0.hotSpot == hand.hotSpot && $0.image.size == hand.image.size } ?? false
        print("鼠标在她身上：\(isHand ? "手形" : "不是手形")")
        if !isHand { fail("鼠标没变手形") }
    }

    private static func moveEvent(dx: Int64) -> NSEvent? {
        let event = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: .zero, mouseButton: .left)
        event?.setIntegerValueField(.mouseEventDeltaX, value: dx)
        return event.flatMap(NSEvent.init(cgEvent:))
    }

    /// 贴一行配置接上，工具全开；走和设置里一样的流程
    private static func connect(_ line: String, to outside: OutsideTools) {
        var result = "没连完"
        let work = Task {
            do {
                guard let draft = try ServerDraft.read(line) else { return result = "是空的" }
                try await outside.tryOut(name: draft.name, how: draft.how, secrets: draft.secrets)
                try outside.keep((outside.candidate?.tools ?? []).map { tool in var next = tool; next.isOn = true; return next })
                result = "接上了 \(draft.name)：\(outside.definitions.map(\.name).joined(separator: " "))"
            } catch { result = "没接上：\(error.localizedDescription)" }
        }
        wait(120) { result != "没连完" }
        work.cancel()
        print(result)
    }

    static func converse(_ lines: [String]) {
        do {
            let environment = ProcessInfo.processInfo.environment
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths, peeker: FilePeeker.fromEnvironment ?? ScreenPeeker(),
                                          runner: environment["DESKPET_DRY_TOOLS"] == nil ? nil : DryToolRunner())
            controller.loadConfig()
            controller.memory.load()
            controller.care.load()
            controller.openTools()
            if let line = environment["DESKPET_CONNECT"] { connect(line, to: controller.abilities.outside) }
            if let folder = environment["DESKPET_TEACH"] { print("教了：\(try controller.abilities.shelf.teach(from: URL(fileURLWithPath: folder)))") }
            if let file = environment["DESKPET_FILE"] {
                controller.take([.file(URL(fileURLWithPath: file))])
                wait(20) { !controller.desk.isBusy }
                print("附件：\(controller.desk.peek?.label ?? "没读到")｜\(controller.desk.peek?.note ?? "")")
            }
            if FilePeeker.fromEnvironment != nil {
                controller.openChat()
                controller.takePeek(.window)
                while controller.desk.isBusy { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
            }
            for line in lines {
                let (start, before) = (Date(), controller.history.messages.count)
                controller.send(line)
                while controller.isReplying {
                    RunLoop.main.run(until: Date().addingTimeInterval(0.05))
                    guard let ask = controller.ask else { continue }
                    let (isAllowed, isAlways) = (["yes", "always"].contains(environment["DESKPET_ANSWER"]), environment["DESKPET_ANSWER"] == "always")
                    print("  〔卡片〕\(ask.question.title) · \(ask.question.to.map { "\($0) · " } ?? "")\(ask.question.detail.replacingOccurrences(of: "\n", with: " | ")) → \(isAlways && ask.question.canAlways ? "以后都行" : isAllowed ? "好" : "不用")")
                    controller.answer(isAllowed, to: ask, isAlways: isAlways)
                }
                if let notice = controller.notice, notice.isError {
                    print("出错：\(notice.text)")
                    exit(1)
                }
                for case let (note, trace?) in controller.history.messages.dropFirst(before).map({ ($0.text, $0.trace) }) { print("  〔记录〕\(note)｜发 \(trace.sent.prefix(80))｜收 \(trace.got.prefix(80))") }
                let reply = controller.history.messages.last?.text ?? ""
                print("你：\(line)\n\(controller.sheet.name)：\(reply)  [\(String(format: "%.1f", Date().timeIntervalSince(start))) 秒]")
            }
            controller.stop()
        } catch {
            print("出错：\(error.localizedDescription)")
            exit(1)
        }
    }
}
