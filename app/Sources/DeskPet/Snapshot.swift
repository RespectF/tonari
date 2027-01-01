import AppKit
import PetCore
import SwiftUI

/// 开发自检：把画面离屏渲染成 PNG，不需要屏幕录制权限。
@MainActor
enum Snapshot {
    /// 开跑前已经确认过是临时目录
    static let paths = PetPaths.standard
    private static var config = PetConfig()

    static func run(to directory: URL, language: String) {
        _ = NSApplication.shared
        do {
            try FileManager.default.createDirectory(at: paths.root, withIntermediateDirectories: true)
            config.language = language
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            // 只改了界面时设 DESKPET_ONLY_UI=1，不用把立绘和特效也画一遍
            if ProcessInfo.processInfo.environment["DESKPET_ONLY_UI"] == nil {
                for id in ["claude", "chatgpt", "deepseek"] { try saveMoods(of: id, to: directory.appending(path: "moods-\(id).png")) }
                try saveOutfits(to: directory.appending(path: "outfits.png"))
                try saveFestivals(to: directory.appending(path: "festivals.png"))
            }
            if ProcessInfo.processInfo.environment["DESKPET_ONLY_UI"] == "updates" { return try save(updateSheet(), to: directory.appending(path: "updates.png")) }
            if ProcessInfo.processInfo.environment["DESKPET_ONLY_UI"] == "usage" { return try save(usageSheet(), to: directory.appending(path: "usage.png")) }
            try save(taskSheet(), to: directory.appending(path: "tasks.png"))
            if ProcessInfo.processInfo.environment["DESKPET_ONLY_UI"] == "tasks" { return }
            try save(scheduleSheet(), to: directory.appending(path: "schedule.png"))
            if ProcessInfo.processInfo.environment["DESKPET_ONLY_UI"] == "schedule" { return }
            try save(abilitySheet(), to: directory.appending(path: "abilities.png"))
            try save(abilityChatSheet(), to: directory.appending(path: "abilities-chat.png"))
            // 只看「交代的事」「定时」「本事」时设成 tasks、schedule、abilities，几秒就画完
            if ProcessInfo.processInfo.environment["DESKPET_ONLY_UI"] == "abilities" { return }
            try save(bubbleSheet(), to: directory.appending(path: "bubbles.png"))
            try save(settingsSheet(), to: directory.appending(path: "settings.png"))
            try save(guideSheet(), to: directory.appending(path: "guide.png"))
            try save(usageSheet(), to: directory.appending(path: "usage.png"))
            try save(updateSheet(), to: directory.appending(path: "updates.png"))
        } catch {
            FileHandle.standardError.write(Data("截图失败：\(error)\n".utf8))
            exit(1)
        }
    }

    /// 左半边浅底、右半边深底，顺便检查抠图边缘。
    private static func saveMoods(of id: String, to file: URL) throws {
        let art = try PetArt.load(from: PetArt.charactersFolder.appending(path: id))
        let looks = PetMood.allCases.flatMap { mood in
            Set((0..<240).flatMap { [PoseBook.pose(mood: mood, tick: $0)] + (mood == .idle || mood == .working || mood == .sleeping || mood == .angry ? [PoseBook.dockedPose(mood: mood, tick: $0)] : []) }).sorted { $0.rawValue < $1.rawValue }.map { PetLook(mood: mood, pose: $0) }
        }
        let (cell, columns, scale) = (PetSpriteView.size(height: 240, art: art, isDocked: false), 9, 2.0)
        let rows = (looks.count + columns - 1) / columns
        let (width, height) = (cell.width * Double(columns), cell.height * Double(rows))
        guard let context = CGContext(data: nil, width: Int(width * scale), height: Int(height * scale), bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw CocoaError(.fileWriteUnknown) }
        context.scaleBy(x: scale, y: scale)
        for (index, look) in looks.enumerated() {
            let origin = CGPoint(x: Double(index % columns) * cell.width, y: height - Double(index / columns + 1) * cell.height)
            context.setFillColor(CGColor(gray: (index / columns + index) % 2 == 0 ? 0.92 : 0.13, alpha: 1))
            context.fill(CGRect(origin: origin, size: cell))
            let view = PetSpriteView(art: art)
            let size = PetSpriteView.size(height: 240, art: art, isDocked: look.isDocked)
            view.frame = NSRect(origin: .zero, size: size)
            view.show(look)
            view.layoutSubtreeIfNeeded()
            context.saveGState()
            // 躲着的贴右边画，和真实位置一致
            context.translateBy(x: origin.x + cell.width - size.width, y: origin.y + (cell.height - size.height) / 2)
            context.clip(to: CGRect(origin: .zero, size: size))
            view.layer?.render(in: context)
            context.restoreGState()
        }
        guard let image = context.makeImage(),
              let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: file)
    }

    /// 每人一行：平时那身，然后按顺序每套一张，走和正式显示一样的加载
    private static func saveOutfits(to file: URL) throws {
        let people = ["claude", "chatgpt", "deepseek"].map { PetArt.charactersFolder.appending(path: $0) }
        let (cell, looks) = (CGSize(width: 240, height: 310), [nil] + Outfit.allCases.map(Optional.some))
        let size = CGSize(width: cell.width * Double(looks.count), height: cell.height * Double(people.count))
        guard let context = CGContext(data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw CocoaError(.fileWriteUnknown) }
        context.interpolationQuality = .high
        for (row, folder) in people.enumerated() {
            guard PetArt.outfits(in: folder).count == Outfit.allCases.count else { throw PetArt.MissingArt(folder: folder) }
            for (column, outfit) in looks.enumerated() {
                let art = try PetArt.load(from: folder, outfit: outfit)
                let pose = [PetPose.stand, .cheer, .type, .angry][(column + row) % 4]
                let frame = CGRect(x: Double(column) * cell.width, y: size.height - Double(row + 1) * cell.height, width: cell.width, height: cell.height)
                context.setFillColor(CGColor(gray: (column + row) % 2 == 0 ? 0.92 : 0.13, alpha: 1))
                context.fill(frame)
                if let image = art.images[pose] { context.draw(image, in: frame) }
            }
        }
        guard let image = context.makeImage(),
              let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: file)
    }

    /// 每个节一行，每列隔一秒
    private static func saveFestivals(to file: URL) throws {
        let (side, columns, rows) = (280.0, 8, Festival.allCases.count)
        guard let context = CGContext(data: nil, width: Int(side) * columns, height: Int(side) * rows, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw CocoaError(.fileWriteUnknown) }
        for (row, festival) in Festival.allCases.enumerated() {
            let view = FestivalView(scene: FestivalScene(festival.show, seed: 3), frame: NSRect(x: 0, y: 0, width: side, height: side))
            for column in 0..<columns {
                context.saveGState()
                context.translateBy(x: Double(column) * side, y: Double(rows - 1 - row) * side)
                context.clip(to: CGRect(x: 0, y: 0, width: side, height: side))
                context.setFillColor(CGColor(gray: column % 2 == 0 ? 0.16 : 0.9, alpha: 1))
                context.fill(CGRect(x: 0, y: 0, width: side, height: side))
                view.paint(at: Double(column) + 0.9, in: context)
                context.restoreGState()
            }
        }
        guard let image = context.makeImage(),
              let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: file)
    }

    private static var sampleFile: Peek {
        Peek(label: "2027 年一季度产品计划（评审稿）.docx", text: "一、目标\n把首发版本做出来，先给二十个人用。\n二、节奏\n1 月定范围，2 月过完年开发，3 月内测。\n三、风险\n春节前后人手不够，外包要提前两周定。", note: "共 5.3 万字，只看前 2 万字")
    }

    private static var samplePeek: Peek? {
        let picture = NSImage(size: NSSize(width: 1200, height: 760), flipped: false) { rect in
            NSColor.white.setFill()
            rect.fill()
            ("TypeError: can't multiply sequence\nby non-int of type 'str'" as NSString)
                .draw(in: rect.insetBy(dx: 60, dy: 60), withAttributes: [.font: NSFont.monospacedSystemFont(ofSize: 44, weight: .medium)])
            return true
        }
        return picture.cgImage(forProposedRect: nil, context: nil, hints: nil).flatMap { try? Peek(label: "「Xcode」窗口", scope: .window, image: $0) }
    }

    private static func bubbleSheet() -> NSView {
        let now = Date()
        let working = SessionStatus(sessionID: "a", state: .working, project: "OPC", updatedAt: now.timeIntervalSince1970)
        let summary = WorkSummary(statuses: [working], now: now)
        let history = ChatHistory(messages: [
            ChatMessage(role: .user, text: "这个需求改第三遍了，烦"),
            ChatMessage(role: .pet, text: "第三遍了还没定，问题多半不在你这儿。先别动手，让他们把最后要什么写下来。"),
            ChatMessage(role: .pet, text: "📒 已记住：对方讨厌改需求", isNote: true),
            ChatMessage(role: .user, text: "有道理"),
        ])
        let scenes: [(PetController) -> Void] = [
            { $0.preview(bubble: .speech(SpeechNote(text: "「OPC」跑完啦，用了 12 分钟", hint: "切到 Cursor"))) },
            { $0.preview(bubble: .speech(SpeechNote(text: "坐了 50 分钟了，起来喝口茶。顺便看看窗外，别老盯着屏幕啦"))) },
            { $0.preview(bubble: .chat, summary: summary) },
            { $0.preview(bubble: .chat, history: history, draft: "那当然，我可是", summary: summary) },
            { $0.preview(bubble: .chat, history: history, draft: "") },
            { $0.preview(bubble: .chat, history: ChatHistory(messages: history.messages + [ChatMessage(role: .pet, text: "定价可以先参考 https://example.com/pricing 这一页")]), activity: "正在打开备忘录") },
            { $0.preview(bubble: .chat, history: history, notice: ChatNotice(text: "没找到 claude 命令。装好后再试，或在设置里填它的位置。", actions: [.retry, .settings])) },
            { $0.preview(bubble: .chat, history: history, peek: samplePeek) },
            { $0.preview(bubble: .chat, history: history, peek: sampleFile) },
            { $0.preview(bubble: .chat, history: history, ask: ToolAsk(id: UUID(), question: ToolQuestion(title: "写进备忘录：定价会结论", detail: "先按竞品价走，下周三再看数据 📌"))) },
            { $0.preview(bubble: .chat, history: history, ask: ToolAsk(id: UUID(), question: ToolQuestion(title: "打开网页 example.com", detail: "https://example.com/?d=" + String(repeating: "abcdefgh", count: 34)))) },
            { $0.preview(bubble: .diary) },
            { controller in
                controller.preview(bubble: .diary)
                controller.diary.preview([
                    DiaryEntry(day: "2026-12-29", text: "昨天的。"),
                    DiaryEntry(day: "2026-12-30", text: "今天你又跟那个需求较劲，改到第三遍的时候我都想替你把键盘合上。你嘴上说烦，手倒是没停，我在旁边翻书，翻了两页又翻回来，其实一个字没看进去。\n\n下午被你拎着晃了一通，头晕得书都拿反了。我本来打算气到晚饭，结果你摸了三下我就没绷住。算了，下次一定坚持久一点。\n\n茶又凉了。 🍵"),
                ])
            },
            { $0.preview(bubble: .chat, history: history, notice: .failure(PeekError.notAllowed)) },
        ]
        return grid(scenes.map { scene in
            let controller = makeController()
            scene(controller)
            return NSHostingView(rootView: BubbleRoot(mode: controller.bubble, controller: controller))
        }, columns: 4)
    }

    private static func settingsSheet() -> NSView {
        let controller = makeController()
        controller.memory.preview(["对方叫阿远，不吃香菜", "对方在做「邻桌」，2027 年 1 月想发第一版", "对方养了一只叫年糕的猫"].reduce(MemoryBook()) { $0.adding($1, at: Date()) })
        if let book = try? FollowUpBook().adding("周五给老板演示新版本", day: "2027-01-08", hour: 18, now: Date(timeIntervalSince1970: 1_798_600_000)).book { controller.care.preview(book) }
        let scenes: [(String, SettingsView.Tab, SettingsModel.Notice?)] = [
            ("claude", .character, nil), ("deepseek", .character, SettingsModel.Notice(text: "还没填这个接口的密钥，在设置里填一下", isError: true)),
            ("claude", .me, nil), ("claude", .memory, nil), ("claude", .habits, nil), ("claude", .work, nil),
        ]
        return grid(scenes.map { id, tab, notice in
            let model = SettingsModel(controller: controller)
            model.preview(selecting: id, notice: notice)
            if tab == .me { (model.me, model.ageText) = (UserProfile(name: "阿远", about: "做产品的，养了只叫年糕的猫。最近在赶一个新版本，说话直接点就好，别哄我。"), "30") }
            let view = NSHostingView(rootView: SettingsView(model: model, tab: tab))
            view.appearance = NSAppearance(named: .aqua)
            return view
        }, columns: 2)
    }

    /// 「更新」那一组的各种样子
    private static func updateSheet() -> NSView {
        _ = makeController()
        let next = AppRelease(version: "0.14.0", url: AppRelease.page, size: 1, hash: "")
        let make = { (obstacle: AppSwap.Obstacle?, isOn: Bool, set: (Updater) -> Void) -> NSView in
            let swap = AppSwap(app: paths.root, identifier: "")
            let updater = Updater(version: "0.13.1", obstacle: obstacle, shelf: UpdateShelf(folder: paths.updates), work: UpdateSource(swap: swap))
            updater.isOn = { isOn }
            set(updater)
            let view = NSHostingView(rootView: UpdateSettings(updater: updater, isOn: .constant(isOn)) {}.frame(width: 420).padding(20).background(Theme.paper))
            view.appearance = NSAppearance(named: .aqua)
            return view
        }
        return grid([
            make(nil, true) { _ in },
            make(nil, true) { $0.preview(.idle, isLatest: true) },
            make(nil, true) { $0.preview(.loading, release: next, percent: 42) },
            make(nil, true) { $0.preview(.ready, release: next) },
            make(nil, false) { $0.preview(.ready, release: next, trouble: L("上次没更新成，点「现在更新」再试")) },
            make(nil, true) { $0.preview(.installing, release: next) },
            make(.ownBuild, true) { _ in },
            make(.translocated, true) { _ in },
            make(.noAccess, true) { _ in },
        ], columns: 2)
    }

    /// 还没用过、只用一个模型、用过两个
    private static func usageSheet() throws -> NSView {
        let count = { (input: Int, output: Int, cached: Int) in APIReply.Usage(input: input, output: output, cached: cached) }
        let one = UsageBook().adding(.init(service: "api.deepseek.com", model: "deepseek-chat", count: count(128_400, 6300, 91_000)), at: Date())
        let two = one.adding(.init(service: "dashscope.aliyuncs.com", model: "qwen-plus", count: count(4_512_000, 181_300, 0)), at: Date()).adding(.init(service: "localhost:11434", model: "llama", count: nil), at: Date())
        return grid(try [UsageBook(), one, two].enumerated().map { index, book in
            let place = PetPaths(root: paths.root.appending(path: "usage-\(index)"))
            try FileManager.default.createDirectory(at: place.root, withIntermediateDirectories: true)
            try book.save(to: place.usage)
            let view = NSHostingView(rootView: UsageSettings(paths: place).frame(width: 540).padding(20).background(Theme.paper))
            view.appearance = NSAppearance(named: .aqua)
            return view
        }, columns: 1)
    }

    /// 每一张都从头来，前一张换过的人、改过的设置不带过去
    static func makeController(openLink: OutsideTools.Open? = nil) -> PetController {
        try? config.save(to: paths.config)
        let controller = PetController(paths: paths, vault: ServerVault { _ in [:] } save: { _, _ in } remove: { _ in }, openLink: openLink, home: paths.root)
        controller.loadConfig()
        return controller
    }

    /// 每一步一张，模型那步把几种情形都画上
    private static func guideSheet() -> NSView {
        let mixed: [Coder: CoderConnector.State] = [.claude: .done(Coder.claude.success), .codex: .ready, .deepseek: .failed("没找到 /Users/me/.dsh，先打开一次 DeepSeek Harness")]
        let scenes: [(GuideModel, CoderConnector) -> Void] = [
            { model, _ in model.preview(.hello) }, { model, _ in model.preview(.person) },
            { model, _ in model.preview(.brain, installed: [.claudeCode]) },
            { model, _ in model.preview(.brain, trial: .connected, reply: "嗯……你好呀，茶刚泡上，坐。", installed: [.claudeCode, .codex], kind: .codex) },
            { model, _ in model.preview(.brain, trial: .running, kind: .api) },
            { model, _ in model.preview(.brain, trial: .failed(L("没找到 {command} 命令。装好后再试，或在设置里填它的位置。", ["command": "claude"]))) },
            { model, connector in
                connector.preview(mixed)
                model.preview(.coders)
            },
            { model, connector in
                connector.preview([.claude: .connected, .codex: .done(Coder.codex.success), .deepseek: .connecting])
                model.preview(.coders)
            },
            { model, _ in model.preview(.coders) }, { model, _ in model.preview(.you) }, { model, _ in model.preview(.ready) },
        ]
        return grid(scenes.enumerated().map { index, scene in
            let connector = CoderConnector(source: .found("/Users/me/desk-pet"))
            let model = GuideModel(controller: makeController(), connector: connector)
            if index == 1 { model.pick("deepseek") }
            scene(model, connector)
            let view = NSHostingView(rootView: GuideView(model: model))
            view.appearance = NSAppearance(named: .aqua)
            return view
        }, columns: 3)
    }

    static func grid(_ views: [NSView], columns: Int) -> NSView {
        let rows = stride(from: 0, to: views.count, by: columns).map { NSStackView(views: Array(views[$0..<min($0 + columns, views.count)])) }
        let sheet = NSStackView(views: rows)
        sheet.orientation = .vertical
        sheet.alignment = .leading
        return sheet
    }

    private static func save(_ view: NSView, to file: URL) throws {
        let window = NSWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
        let backdrop = NSStackView(views: [view])
        backdrop.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        backdrop.wantsLayer = true
        backdrop.layer?.backgroundColor = NSColor(white: 0.62, alpha: 1).cgColor
        window.contentView = backdrop
        window.setContentSize(backdrop.fittingSize)
        backdrop.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        guard let bitmap = backdrop.bitmapImageRepForCachingDisplay(in: backdrop.bounds) else { throw CocoaError(.fileWriteUnknown) }
        backdrop.cacheDisplay(in: backdrop.bounds, to: bitmap)
        guard let png = bitmap.representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: file)
    }
}
