import AppKit
import Observation
import PetCore

/// 桌宠的大脑：汇总工作状态、聊天和互动，决定她的姿势和气泡。
@MainActor
@Observable
final class PetController {
    private(set) var bubble: BubbleMode = .hidden
    private(set) var history = ChatHistory()
    private var rawDraft = ""
    var draft: String { PromptBuilder.cleanReply(rawDraft) }
    /// 聊天窗里的提示或报错
    private(set) var notice: ChatNotice?
    /// 还没发出去的话；关掉聊天窗再打开还在
    var typed = ""
    private(set) var isReplying = false
    private(set) var summary = WorkSummary.empty
    private(set) var config = PetConfig()
    private(set) var packs: [CharacterPack] = []
    /// 界面和她说话用的语言；窗口照它重画
    private(set) var language = Language.zhHans
    @ObservationIgnored var onLanguageChanged: (() -> Void)?
    /// 现在这个角色的设定，已经合上用户的改动
    private(set) var sheet = CharacterSheet(name: "小克")
    private(set) var look = PetLook(mood: .idle, pose: .stand)
    /// 正躲在屏幕边上
    private(set) var isDocked = false
    /// 正在动手做的事，以及等你点头的事
    private(set) var activity: String?
    private(set) var ask: ToolAsk?

    @ObservationIgnored let paths: PetPaths
    /// 等你确认要不要发的截图或文件
    @ObservationIgnored let desk: AttachmentDesk
    @ObservationIgnored let diary: DiaryKeeper
    @ObservationIgnored let memory: MemoryKeeper
    @ObservationIgnored let care: CareKeeper
    /// 接了哪些外面的工具、教过哪些做法
    @ObservationIgnored let abilities: Abilities
    /// 交代给她、在后台办的事
    let tasks: TaskKeeper
    /// 她会的变了，下一句话换段新对话她才知道
    @ObservationIgnored private var isOutdated = false
    /// 换人、换衣服后要换立绘
    @ObservationIgnored var onLookChanged: ((CharacterPack, Outfit?) -> Void)?
    @ObservationIgnored var onFestival: ((Festival) -> Void)?
    @ObservationIgnored let wardrobe = Wardrobe()
    /// 刚才主动问过什么，下一句话顺便告诉她
    @ObservationIgnored private var askedNews: String?
    /// 眼下这段对话里有没有外来的内容：你给的文件、截图，或外接工具带回来的
    @ObservationIgnored private(set) var hasOutsideContent = false
    /// 是这段对话里才有的，不是从聊天记录里带来的
    @ObservationIgnored private var metOutside = false
    /// 节日祝福说完之前，别的提醒先等等
    @ObservationIgnored private var greetingUntil = Date.distantPast
    /// 刚发出去的那句，没成时可以原样再试一次
    @ObservationIgnored private var attempt: Attempt?
    /// 正在赌气；单独记一份，聊天窗里那行小字才会跟着变
    private(set) var isSulky = false
    @ObservationIgnored var onOpenSettings: (() -> Void)?
    @ObservationIgnored var onOpenGuide: (() -> Void)?
    /// 在设置里点了「现在更新」
    @ObservationIgnored var onInstallUpdate: (() -> Void)?
    @ObservationIgnored private var engine: any ChatBackend
    @ObservationIgnored private var lines = PetLines()
    @ObservationIgnored let tools: ToolHost
    @ObservationIgnored private var toolSocket: ToolSocket?
    @ObservationIgnored let errands: Errands
    /// 真正动手的地方，聊天和后台办事共用
    @ObservationIgnored let runner: any ToolRunning
    /// 后台办事时留下的小记录，不算在正聊着的这句头上
    @ObservationIgnored private var isOnTask = false
    /// 该顺便告诉她的那几句里，有没有外面来的内容
    @ObservationIgnored private var isNewsOutside = false
    @ObservationIgnored private var timerNoticeUntil = Date.distantPast
    @ObservationIgnored private var frontApp: FrontApp?
    @ObservationIgnored private var focus = AppFocus()
    @ObservationIgnored private var timer: Timer?
    @ObservationIgnored private var tick = 0
    @ObservationIgnored private var tracker = WorkTracker()
    @ObservationIgnored private var reminders = ReminderPolicy()
    @ObservationIgnored private(set) var isDragged = false
    @ObservationIgnored private var isHovered = false
    @ObservationIgnored private var dock = DockState()
    @ObservationIgnored private var temper = Temper()
    @ObservationIgnored private var wasDizzy = false
    /// 脾气是谁的
    @ObservationIgnored private var temperOwner = ""
    @ObservationIgnored private var pettedUntil = Date.distantPast
    @ObservationIgnored private var celebratingUntil = Date.distantPast
    @ObservationIgnored private var caringUntil = Date.distantPast
    @ObservationIgnored private var speechUntil = Date.distantFuture
    @ObservationIgnored private var isSpeechHeld = false
    @ObservationIgnored private var idleSeconds: Double = 0
    /// 这么多秒没碰电脑，才算走开了
    private static let awaySeconds = 120.0
    /// 她说的话会一直留到你回来；走开这么久了就不等你看了
    private static let longAwaySeconds = 1800.0
    @ObservationIgnored let updater: Updater
    /// 时间和空闲时长从哪来；自检时换成假的，好演一遍零点
    @ObservationIgnored var clock: () -> Date = { Date() }
    @ObservationIgnored var idleTime: () -> Double = { CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!) }

    /// 自检时把会碰钥匙串、连外面、读你个人文件夹的都换成假的
    init(paths: PetPaths, peeker: any Peeking = ScreenPeeker(), runner: (any ToolRunning)? = nil, vault: ServerVault = KeyVault.servers, openLink: OutsideTools.Open? = nil, home: URL = URL(fileURLWithPath: NSHomeDirectory()), core: Bundle = .main) {
        self.paths = paths
        self.runner = runner ?? ToolRunner()
        tasks = TaskKeeper(paths: paths, app: core)
        desk = AttachmentDesk(peeker: peeker)
        diary = DiaryKeeper(paths: paths)
        tools = ToolHost(runner: self.runner)
        memory = MemoryKeeper(paths: paths)
        care = CareKeeper(paths: paths)
        errands = Errands(paths: paths, memory: memory, care: care)
        engine = ChatBackends.make(BrainConfig(), paths: paths, tools: nil)
        updater = Updater.make(paths: paths)
        let switches = Switches()
        abilities = Abilities(outside: OutsideTools(paths: paths, vault: vault, open: openLink, log: Log.note), shelf: SkillShelf(paths: paths, home: home, log: Log.note)) { switches.canAct() }
        switches.canAct = { [weak self] in self?.config.tools == true }
        learn()
        handOver()
        tools.onActivity = { [weak self] in self?.showActivity($0) }
        tools.onAsk = { [weak self] in self?.showAsk($0) }
        tools.handleLocally = { [weak self] call in
            guard let self else { return nil }
            return try errands.run(call, config: config, now: clock())
        }
        // 文件名是别人起的，日程邀请是别人发的，都可能藏着使唤她的话
        tools.onOutside = { [weak self] in self?.meetOutside() }
        // 这段对话里没有外来内容时，这些小事不用问
        tools.extraQuestion = { [weak self] call in self.flatMap { $0.hasOutsideContent ? $0.errands.question(for: call) : nil } }
        errands.onNote = { [weak self] in
            if self?.isOnTask == false { self?.attempt?.hasActed = true }
            self?.remember(note: $0)
        }
        desk.onNotice = { [weak self] in self?.notice = $0 }
        care.onAsk = { [weak self] in self?.askAbout($0) }
        memory.onTidied = { [weak self] in self?.remember(note: "📒 " + L("整理了小本子：{news}。在设置里能看能改", ["news": $0])) }
    }

    // MARK: 启停

    /// 之前要先 `loadConfig()`，窗口才知道该画谁。
    func start() {
        try? FileManager.default.removeItem(at: paths.quitFlag)
        if isFirstRun { updateConfig { $0.guided = false } }
        loadTimers()
        diary.load()
        memory.load()
        care.load()
        openTools()
        arrangeTasks()
        let timer = Timer(timeInterval: 1 / Double(PoseBook.ticksPerSecond), repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.step() }
        }
        timer.tolerance = 0.03
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        // 引导窗里她自己会打招呼
        if config.guided, history.messages.isEmpty, case .hidden = bubble { speak(lines.greeting(name: sheet.name)) }
    }

    func stop() {
        timer?.invalidate()
        engine.shutdown()
        tasks.stop()
        updater.stop()
        abilities.outside.quit()
        diary.stop()
        memory.stop()
        care.stop()
        toolSocket?.shutdown()
    }

    // MARK: 每帧

    private func step() {
        tick += 1
        if tick % 4 == 0 { refreshWork() }
        if tick % PoseBook.ticksPerSecond == 0 { everySecond() }
        let (mood, now) = (currentMood(), clock())
        // 躲着时鼠标靠近只是多探一点，不算叫她出来
        let isEngaged = bubble != .hidden || (!config.autoHide && dock.edge == nil) || (isHovered && !isDocked)
        dock = dock.observing(mood: mood, isEngaged: isEngaged, now: now)
        refreshLook(mood: mood, isDocked: dock.isDocked(at: now))
    }

    private func refreshLook(mood: PetMood, isDocked next: Bool) {
        if next != isDocked { isDocked = next }
        let tick = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : tick
        let pose = next ? PoseBook.dockedPose(mood: mood, tick: tick) : PoseBook.pose(mood: mood, tick: tick)
        let nextLook = PetLook(mood: mood, pose: pose)
        if nextLook != look { look = nextLook }
        let sulky = temper.phase(at: clock()) != .calm
        if sulky != isSulky { isSulky = sulky }
    }

    /// 立刻从边上出来，不等下一帧，保证气泡贴着她。
    private func comeOut() {
        dock = dock.cameOut()
        refreshLook(mood: currentMood(), isDocked: false)
    }

    /// 躲在哪一边；自己躲的时候都在右边
    var dockEdge: DockEdge { dock.edge ?? .right }

    /// 你把她塞到屏幕边上：马上藏好，直到你再把她拖出来。
    func tuck(at edge: DockEdge) {
        if case .speech = bubble { bubble = .hidden }
        let (mood, now) = (currentMood(), clock())
        dock = DockState.tucked(at: edge).observing(mood: mood, isEngaged: bubble.isWindow, now: now)
        refreshLook(mood: mood, isDocked: dock.isDocked(at: now))
    }

    private func currentMood() -> PetMood {
        let now = clock()
        var input = MoodInput()
        input.isDragged = isDragged
        input.isPetted = now < pettedUntil
        input.isTalking = isReplying && !draft.isEmpty
        input.isThinking = isReplying && draft.isEmpty && activity == nil
        input.isCelebrating = now < celebratingUntil
        input.isCaring = now < caringUntil
        input.someoneWaiting = !summary.waiting.isEmpty || ask != nil || tasks.needsYou || now < timerNoticeUntil
        input.someoneWorking = !summary.working.isEmpty || activity != nil || tasks.isBusy
        input.temper = temper.phase(at: now)
        input.isWriting = diary.isWriting || bubble == .diary
        input.userIdleSeconds = idleSeconds
        return MoodResolver.resolve(input)
    }

    private func everySecond() {
        let now = clock()
        idleSeconds = idleTime()
        abilities.outside.closeIfIdle()
        updateFrontApp()
        focus = focus.observing(config.appAwareness ? frontApp?.name : nil, now: now, idleSeconds: idleSeconds)
        expireSpeech(now: now)
        startSulking(now: now)
        diary.everySecond(now: now, idleSeconds: idleSeconds, app: config.appAwareness ? frontApp?.name : nil, isOn: config.diary, sheet: sheet, me: config.me, history: history)
        if config.memory, !isReplying {
            memory.everySecond(now: now, character: config.character, history: history, me: config.me, brain: sheet.brain, isNight: Calendar.civil.component(.hour, from: now) >= DiaryClock.writingHour)
        }
        changeClothes(now: now)
        fireTimers(now: now)
        greetFestival(now: now)
        // 零点的祝福别被“这么晚还不睡”顶掉，等她说完再催
        guard now >= greetingUntil else { return }
        announceDiary()
        if config.care, isFree, !isReplying { care.askIfDue(now: now, sheet: sheet, me: config.me, memories: config.memory ? memory.book.lines : []) }
        let step = reminders.advanced(now: now, idleSeconds: idleSeconds, breakMinutes: config.breakMinutes)
        reminders = step.policy
        if case .takeBreak = step.reminder, !config.quiet { note(.breakReminder) }
        if let reminder = step.reminder, !config.quiet {
            caringUntil = now.addingTimeInterval(10)
            speak(lines.text(for: reminder, focus: focus.app.map { ($0, focus.minutes(at: now)) }, seed: seed))
        }
    }

    private func refreshWork() {
        do {
            let now = clock()
            let statuses = try StatusStore.load(from: paths.sessions, now: now)
            let latest = WorkSummary(statuses: statuses, now: now)
            if latest != summary { summary = latest }
            let step = tracker.advanced(with: statuses)
            tracker = step.tracker
            step.events.forEach(announce)
        } catch {
            Log.note("工作状态读取失败：\(error)")
        }
    }

    private func announce(_ event: WorkEvent) {
        switch event {
        case let .finished(project, seconds, hostApp):
            celebratingUntil = clock().addingTimeInterval(4)
            guard seconds >= PetLines.announceAfterSeconds else { return }
            note(.finished(project: project, seconds: seconds))
            tasks.worked(project: project, seconds: seconds)
            guard !config.quiet else { return }
            speak(lines.text(for: event, seed: seed), hostApp: hostApp)
        case let .needsYou(_, hostApp):
            guard !config.quiet else { return }
            speak(lines.text(for: event, seed: seed), hostApp: hostApp, seconds: 20)
        }
    }

    private var seed: Int { tick / 7 }

    // MARK: 气泡

    private static let speechGrace: Double = 6

    /// 引导走完、后台有了消息，她在桌面上说一句。
    func say(_ text: String, seconds: Double = 10, nod: SpeechNote.Nod? = nil) { speak(text, nod: nod, seconds: seconds) }

    /// 正在聊天或翻日记时不打断，工作情况在聊天窗顶部能看到。
    private func speak(_ text: String, hostApp: String? = nil, opensDiary: Bool = false, nod: SpeechNote.Nod? = nil, seconds: Double = 10) {
        guard !bubble.isWindow else { return }
        speechUntil = clock().addingTimeInterval(PetLines.readingSeconds(text, atLeast: seconds))
        isSpeechHeld = false
        comeOut()
        bubble = .speech(.hinted(text, hostApp: hostApp, opensDiary: opensDiary, nod: nod))
    }

    /// 鼠标停在气泡上，说明你在看，先别收。
    func holdSpeech(_ isHeld: Bool) { isSpeechHeld = isHeld }

    /// 你不在电脑前时也不收，回来还看得见。
    private func expireSpeech(now: Date) {
        guard case .speech = bubble else { return }
        if isSpeechHeld || idleSeconds >= 30 { speechUntil = max(speechUntil, now.addingTimeInterval(Self.speechGrace)) }
        if now >= speechUntil { bubble = .hidden }
    }

    func toggleChat() {
        if bubble.isWindow { closeBubble() } else { openChat() }
    }

    func openChat() {
        comeOut()
        bubble = .chat
        warmUp()
        if config.tools { abilities.outside.warm() }
    }

    /// 会的变了：正说着就等说完，下一句换段新对话。
    func renew() {
        isOutdated = isReplying
        if !isReplying { engine.shutdown() }
    }

    private func freshen() { if isOutdated, !isReplying { renew() } }

    /// 先把对话准备好，发第一句时不用等
    private func warmUp() {
        freshen()
        do { try engine.warmUp { startConversation(history: history) } } catch { notice = ChatNotice(text: error.localizedDescription, actions: wayOut) }
    }

    func closeBubble() {
        bubble = .hidden
        tidyChat()
    }

    /// 离开聊天窗：截图和文件不留过夜，带附件的那句也就不能再试了。
    private func tidyChat() {
        dropPeek()
        if attempt?.shot != nil {
            attempt = nil
            notice = notice.map { ChatNotice(text: $0.text, actions: $0.actions.filter { $0 != .retry }, isError: $0.isError) }
        }
        if notice?.isError == false { notice = nil }
    }

    func openDiary() {
        comeOut()
        tidyChat()
        diary.reloadEntries()
        diary.markRead()
        bubble = .diary
    }

    /// 你走开了、她手上也没事：这时关掉重开，你不会察觉
    var canLeave: Bool {
        let isBusy = isReplying || ask != nil || tasks.isBusy || tasks.needsYou || diary.isWriting || memory.isTidying || care.isAsking
        // 打了一半的字、放进来还没发的图，重开就没了
        let hasDraft = !typed.isEmpty || desk.peek != nil || desk.isBusy
        let away = idleTime()
        var isSpeaking = false
        if case .speech = bubble { isSpeaking = true }
        return away >= (isSpeaking ? Self.longAwaySeconds : Self.awaySeconds) && (isSpeaking || bubble == .hidden) && !isDragged && !isBusy && !hasDraft
    }

    /// 你在电脑前、没开着别的气泡，也没让她安静：这时候她才主动开口。
    private var isFree: Bool { idleSeconds < 30 && bubble == .hidden && !config.quiet && !isDragged }

    private func announceDiary() {
        guard let news = diary.news, isFree else { return }
        diary.markAnnounced()
        speak(lines.diary(isToday: news.day == DiaryClock.day(of: clock().addingTimeInterval(-3600 * 3)), seed: seed), opensDiary: true, seconds: 20)
    }

    /// 日记关着就什么都不记。
    private func note(_ event: DayLog.Event) { if config.diary { diary.record(event) } }

    func tapSpeech(_ note: SpeechNote) {
        guard !note.opensDiary else { return openDiary() }
        if let nod = note.nod { tasks.agree(to: nod) }
        guard let id = note.hostApp, let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) else {
            openChat()
            return
        }
        bubble = .hidden
        NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { _, error in
            if let error { Log.note("切换 App 失败：\(error)") }
        }
    }

    // MARK: 互动

    func dragChanged(_ dragging: Bool) {
        isDragged = dragging
        // 一直晃到松手，从松手开始算
        if !dragging, temper.phase(at: clock()) == .dizzy { temper = temper.shaken(at: clock()) }
        dock = DockState()
        comeOut()
    }

    func hoverChanged(_ isInside: Bool) { isHovered = isInside }

    func petted() {
        guard temper.phase(at: clock()) != .calm else {
            pettedUntil = clock().addingTimeInterval(2.5)
            return
        }
        if let reaction = soothe() { speak(lines.text(for: reaction, seed: seed), seconds: 5) }
    }

    /// 拎着来回甩，她就晕了；松手后再晕一会儿，然后生气。
    func shaken() {
        if temper.phase(at: clock()) != .dizzy { note(.dizzy(who: config.character)) }
        temper = temper.shaken(at: clock())
        wasDizzy = true
        if case .speech = bubble { bubble = .hidden }
    }

    private func startSulking(now: Date) {
        guard wasDizzy, temper.phase(at: now) != .dizzy else { return }
        wasDizzy = false
        speak(lines.sulk(seed: seed))
    }

    private func soothe(byApology: Bool = false) -> Temper.Reaction? {
        let step = byApology ? temper.apologized(at: clock()) : temper.soothed(at: clock())
        temper = step.temper
        if step.reaction == .forgiven {
            pettedUntil = clock().addingTimeInterval(3)
            note(.forgiven(who: config.character))
        }
        return step.reaction
    }

    // MARK: 过节和换装

    private static let greetedKey = "greetedFestival"
    private static let greetingSeconds: Double = 15

    /// 每个节只主动送一次祝福。
    private func greetFestival(now: Date) {
        let isChatting = bubble == .chat && !isReplying && idleSeconds < 30 && !config.quiet
        guard config.festivals, isFree || isChatting, let festival = FestivalPolicy.due(at: now, greeted: UserDefaults.standard.string(forKey: Self.greetedKey)) else { return }
        UserDefaults.standard.set(FestivalPolicy.mark(festival, on: now), forKey: Self.greetedKey)
        celebrate(festival)
    }

    func celebrate(_ festival: Festival) {
        if festival.isCheerful { celebratingUntil = clock().addingTimeInterval(8) }
        greetingUntil = clock().addingTimeInterval(Self.greetingSeconds)
        let text = lines.festival(festival, seed: seed)
        // 正聊着就说在聊天里，弹不了气泡
        if bubble == .chat { remember(ChatMessage(role: .pet, text: text)) } else { speak(text, seconds: Self.greetingSeconds) }
        onFestival?(festival)
    }

    /// 你在菜单里挑的。
    func wear(_ choice: OutfitChoice) {
        updateConfig { $0.outfit = choice.rawValue }
        changeClothes(now: clock())
    }

    private func changeClothes(now: Date) {
        guard !isDragged, let pack, wardrobe.change(pack, sheet: sheet, choice: config.outfit, now: now) else { return }
        onLookChanged?(pack, outfit)
    }

    // MARK: 惦记

    /// 她主动问的也写进聊天，你点开就能接着说。
    private func askAbout(_ text: String) {
        remember(ChatMessage(role: .pet, text: text))
        addNews("你刚才主动问了对方：\(text)")
        speak(text, seconds: 40)
    }

    private func addNews(_ line: String) { askedNews = [askedNews, line].compactMap { $0 }.joined(separator: "；") }

    /// 后台有了结果：写进聊天，下一句话顺便让她知道自己说过。
    func tellNews(_ text: String, title: String, isTainted: Bool) {
        let message = ChatMessage(role: .pet, text: text)
        remember(isTainted ? message.markedOutside : message)
        addNews("对方之前交代的「\(title)」你在后台办过了，已经跟对方说了：\(text)")
        if isTainted { isNewsOutside = true }
    }

    /// 后台办事用自带的工具，已经问过你了。
    func handle(_ call: ToolCall) async throws -> String {
        // 你可能不在跟前，不能突然弹系统的授权窗
        if case .readCalendar = call, !runner.hasAskedCalendar { throw ToolError("还没让看日历。让对方在聊天里说一声「看看今天的日程」，系统会问要不要允许") }
        let result: String?
        do {
            isOnTask = true
            defer { isOnTask = false }
            result = try errands.run(call, config: config, now: clock())
        }
        if let result { return result }
        return try await runner.run(call)
    }

    // MARK: 看一眼

    /// 记住最近在用的 App；桌宠自己弹确认框时不算。
    private func updateFrontApp() {
        guard let app = NSWorkspace.shared.frontmostApplication, app.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        frontApp = FrontApp(pid: app.processIdentifier, name: app.localizedName ?? L("未知 App"))
    }

    /// 只由聊天窗里的按钮调用。拍好先放在输入框上方，你点发送才会传出去。
    func takePeek(_ scope: PeekScope) {
        guard !desk.isBusy, !isReplying else { return }
        updateFrontApp()
        notice = nil
        desk.capture(scope, app: frontApp)
    }

    func dropPeek() { desk.discard() }

    // MARK: 动手

    /// 通道开不了只影响工具，聊天照常。
    func openTools() {
        do {
            let host = tools
            toolSocket = try ToolSocket(path: paths.toolSocket.path, session: { await host.session }) { await host.respond(to: $0, session: $1) }
        } catch {
            Log.note("工具通道打开失败：\(error.localizedDescription)")
            speak(L("我的工具箱打不开，这次只能陪你聊天"))
        }
    }

    func answer(_ isAllowed: Bool, to ask: ToolAsk, isAlways: Bool = false) { tools.answer(isAllowed, to: ask.id, isAlways: isAlways) }

    /// 这段对话里进来了外面的内容，之后的话可能复述它。
    func meetOutside() { (hasOutsideContent, metOutside) = (true, true) }

    private func showActivity(_ text: String?) {
        activity = text
        if text != nil { attempt?.hasActed = true }
        engine.keepAlive()
    }

    private func showAsk(_ next: ToolAsk?) {
        ask = next
        engine.keepAlive()
        if next != nil, bubble != .chat {
            comeOut()
            bubble = .chat
        }
    }

    /// 中断当前回复：没回答的卡片按“不用”处理。
    private func endChatProcess() {
        engine.shutdown()
        tools.endSession()
        activity = nil
        isReplying = false
        rawDraft = ""
    }

    // MARK: 提醒

    private func loadTimers() {
        do { try errands.load() } catch {
            Log.note("提醒读取失败：\(error)")
            speak(L("之前让我记的提醒读不出来了，麻烦再说一遍"))
        }
    }

    /// 到点必须让你看到：安静模式也弹；正在聊天就直接说在聊天里。
    private func fireTimers(now: Date) {
        let due = errands.due(at: now)
        if !due.isEmpty { ring("⏰ " + due.map(\.text).joined(separator: "\n⏰ ")) }
    }

    func ring(_ text: String, isTainted: Bool = false) {
        timerNoticeUntil = clock().addingTimeInterval(8)
        let message = ChatMessage(role: .pet, text: text)
        remember(isTainted ? message.markedOutside : message)
        // 翻日记时弹不了气泡，换到聊天窗让你看见
        if bubble == .diary { openChat() }
        speak(text, seconds: 120)
    }

    // MARK: 聊天

    /// 后端开始一段新对话时才会来要提示词，之前看过的文件它已经没有了。
    /// 不过她复述过的内容还在聊天记录里，会跟着提示词带进去，那就还算有外来内容。
    private func startConversation(history: ChatHistory) -> String {
        (hasOutsideContent, metOutside) = (PromptBuilder.recallsOutside(history), false)
        return systemPrompt(history: history)
    }

    func send(_ raw: String) {
        let typed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let shot = desk.peek
        guard !typed.isEmpty || shot != nil, !isReplying, !desk.isBusy else { return }
        let question = typed.isEmpty ? L("你看看这个") : typed
        let text = shot.map { $0.scope == nil ? SharedFile.note($0.label, text: question) : PromptBuilder.peekNote($0.label, text: question) } ?? question
        let (earlier, said) = (history, ChatMessage(role: .user, text: text))
        freshen()
        notice = nil
        rawDraft = ""
        remember(said)
        attempt = Attempt(messages: [said.id], typed: typed, shot: shot)
        do {
            let now = clock()
            let isForgiving = Temper.isApology(typed) && soothe(byApology: true) == .forgiven
            let feeling = isForgiving ? "你刚才在赌气，对方这句道歉让你消气了" : temper.line(at: now)
            let plain = PromptBuilder.userMessage(text, now: now, work: summary.line(coder: sheet.coder), focus: focus.line(at: now), feeling: feeling, news: [wardrobe.news, askedNews].compactMap { $0 })
            // 打了 `/名字` 的，把那个做法一起给她
            let lesson = try abilities.lesson(for: typed)
            let message = [plain, lesson].compactMap { $0 }.joined(separator: "\n\n")
            try engine.send(shot?.text.map { SharedFile.message(message, content: $0) } ?? message, jpeg: shot?.jpeg) { startConversation(history: earlier) }
            // 没发出去就留着，不用重新拖一遍
            desk.put(nil)
            if shot != nil || lesson != nil || (askedNews != nil && isNewsOutside) { meetOutside() }
            (askedNews, isNewsOutside) = (nil, false)
            wardrobe.newsTold()
            isReplying = true
        } catch {
            engine.shutdown()
            fail(error.localizedDescription)
        }
    }

    private var wayOut: [ChatNotice.Action] { attempt == nil ? [.settings] : [.retry, .settings] }

    private func fail(_ reason: String) {
        // 她可能已经定好提醒、写完备忘录了，原样再来一遍会重复
        let hasActed = attempt?.hasActed == true
        if hasActed { attempt = nil }
        notice = ChatNotice(text: hasActed ? reason + "\n" + L("刚才那件事可能已经办了，先看一眼再决定要不要重说。") : reason, actions: wayOut)
        if bubble != .chat { speak(L("刚才那句没接上，点开看看")) }
    }

    /// 把刚才没成的那句原样再发一次，聊天里不留两遍。
    func retry() {
        guard !isReplying, !desk.isBusy, let last = attempt else { return }
        let waiting = desk.peek
        replaceHistory(last.messages.reduce(history) { $0.removing($1) })
        desk.put(last.shot)
        send(last.typed)
        // 这次又没发出去时，留在输入框上的是旧附件，新放的那份让位
        if desk.peek == nil { desk.put(waiting) }
    }

    /// 不想听了：已经说出来的留着，后面的不要。
    func stopReply() {
        guard isReplying else { return }
        cutOff()
        attempt = nil
        warmUp()
    }

    /// 中断回复，已经说出来的半句留在聊天里。
    private func cutOff() {
        let said = isReplying ? draft : ""
        endChatProcess()
        guard !said.isEmpty else { return }
        let half = ChatMessage(role: .pet, text: said + "……")
        remember(half)
        attempt?.messages.append(half.id)
    }

    func dismissNotice() { (notice, attempt) = (nil, nil) }

    private func receive(_ event: StreamEvent) {
        guard isReplying else { return }
        switch event {
        case .began:
            rawDraft = ""
        case let .delta(text):
            rawDraft += text
        case let .finished(text):
            isReplying = false
            rawDraft = ""
            attempt = nil
            let reply = PromptBuilder.cleanReply(text)
            remember(ChatMessage(role: .pet, text: reply))
            if bubble != .chat { speak(reply) }
        case let .failed(reason):
            cutOff()
            fail(reason)
        }
    }

    private var historyFile: URL { paths.history(of: config.character) }

    /// 读不出来时把坏文件改名留底，免得下一句话把它覆盖掉。
    func loadHistory() {
        do { history = try ChatHistory.load(from: historyFile) } catch {
            Log.note("聊天记录读取失败：\(error)")
            let backup = historyFile.deletingLastPathComponent().appending(path: "chat-history.broken-\(Int(clock().timeIntervalSince1970)).json")
            try? FileManager.default.moveItem(at: historyFile, to: backup)
            history = ChatHistory()
            speak(L("以前的聊天记录读不出来了，咱们重新认识一下"))
        }
    }

    private func remember(_ message: ChatMessage) { replaceHistory(history.appending(metOutside ? message.markedOutside : message)) }
    func remember(note: String, trace: ChatMessage.Trace? = nil) { remember(ChatMessage(role: .pet, text: note, isNote: true, trace: trace)) }
    /// 聊天窗里的一句小提醒；nil 是收起来
    func tip(_ text: String?) { notice = text.map { .tip($0) } }

    func clearHistory() {
        endChatProcess()
        dropPeek()
        (notice, attempt) = (nil, nil)
        (askedNews, isNewsOutside) = (nil, false)
        replaceHistory(ChatHistory())
    }

    private func replaceHistory(_ next: ChatHistory) {
        history = next
        do { try next.save(to: historyFile) } catch {
            notice = ChatNotice(text: L("聊天记录没存上：{reason}", ["reason": error.localizedDescription]))
        }
    }

    // MARK: 设置

    /// 还没有设置文件，说明是第一次用
    var isFirstRun: Bool { !FileManager.default.fileExists(atPath: paths.config.path) }

    func loadConfig() {
        do { config = try PetConfig.load(from: paths.config) ?? PetConfig() } catch {
            Log.note("设置读取失败：\(error)")
            // 坏文件改名留底，免得下次保存把它覆盖掉
            let backup = paths.config.deletingLastPathComponent().appending(path: "config.broken-\(Int(clock().timeIntervalSince1970)).json")
            try? FileManager.default.moveItem(at: paths.config, to: backup)
            try? config.save(to: paths.config)
            speak(L("设置文件格式不对，我先按默认的来。原来那份改名叫 {file}", ["file": backup.lastPathComponent]))
        }
        useLanguage(config.language)
        packs = PetArt.characters(custom: paths.characters)
        config = config.tidied(for: packs)
        enterCharacter()
    }

    /// 换语言：先换文字表，窗口和菜单再照着重画。
    func useLanguage(_ choice: String) {
        let next = LanguageTables.use(choice)
        guard next != language else { return }
        language = next
        tasks.refresh()
        onLanguageChanged?()
    }

    /// 删了自己加的形象后，换人菜单里也去掉。
    func reloadPacks() { packs = PetArt.characters(custom: paths.characters) }

    /// 钥匙串里的密钥改了或删了，正在用的那份也要扔掉。
    func forgetKey() {
        guard sheet.brain.kind == .api else { return }
        let wasReplying = isReplying
        cutOff()
        if wasReplying { fail(L("密钥换了，刚才那句没说完")) }
    }

    var pack: CharacterPack? { packs.first { $0.id == config.character } ?? packs.first }

    /// 换上当前角色的设定、聊天记录、日记和模型。`isSamePerson` 为真时只是改了设定，没说完的事还留着。
    private func enterCharacter(isSamePerson: Bool = false) {
        endChatProcess()
        if !isSamePerson {
            dropPeek()
            (notice, attempt) = (nil, nil)
        }
        guard let pack else { return }
        config.character = pack.id
        sheet = pack.sheet(with: config.changes[pack.id])
        if temperOwner != pack.id { (temperOwner, temper, wasDizzy, pettedUntil) = (pack.id, Temper(), false, .distantPast) }
        lines = PetLines(own: pack.preset.lines)
        Theme.use(sheet.accent)
        engine.onEvent = nil
        engine = ChatBackends.make(sheet.brain, paths: paths, tools: config.tools ? tools : nil) { [weak self] in self?.tip(L("这个模型的接口不收外接工具的写法，这段聊天先不带它们")) }
        isOutdated = false
        engine.onEvent = { [weak self] in self?.receive($0) }
        try? FileManager.default.createDirectory(at: historyFile.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        loadHistory()
        diary.use(character: pack.id)
        memory.stop()
        care.stop()
        putOn(pack)
        (askedNews, isNewsOutside) = (nil, false)
    }

    private func putOn(_ pack: CharacterPack) {
        wardrobe.open(pack, sheet: sheet, choice: config.outfit, now: clock())
        onLookChanged?(pack, outfit)
    }

    /// 换人、改设定、换语言都走这里；没动到桌面上这位的，不打断她说话。
    func apply(_ next: PetConfig) throws {
        let (tidy, before) = (next.tidied(for: packs), config)
        try tidy.save(to: paths.config)
        let isNewPerson = tidy.character != before.character, isNewLanguage = Language.resolve(tidy.language) != language
        let isChanged = isNewPerson || isNewLanguage || tidy.changes[tidy.character] != before.changes[tidy.character] || tidy.tools != before.tools || tidy.me != before.me
        // 半句话要记在原来这位的聊天里，得赶在换人之前
        let wasReplying = isReplying
        if isChanged { cutOff() }
        config = tidy
        if !tidy.tools { abilities.outside.closeAll() }
        arrangeTasks()
        tasks.refresh()
        if isNewLanguage {
            useLanguage(tidy.language)
            if case .speech = bubble { bubble = .hidden }
        }
        reloadPacks()
        guard isChanged else {
            // 图片文件夹里可能加了新图
            if let pack { putOn(pack) }
            return
        }
        if isNewPerson { bubble = .hidden }
        enterCharacter(isSamePerson: !isNewPerson)
        if isNewPerson { speak(lines.greeting(name: sheet.name)) } else if wasReplying { fail(L("设置改了，刚才那句没说完")) }
    }

    /// 先重读文件再改，避免覆盖用户手动编辑的内容；文件坏了就不写。
    func updateConfig(_ change: (inout PetConfig) -> Void) {
        do {
            var next = try PetConfig.load(from: paths.config) ?? config
            change(&next)
            // 你手动改过文件里的角色或设定，要整个换过去，不能只换名字
            guard next.character == config.character, next.tidied(for: packs).changes == config.changes, next.tools == config.tools, next.me == config.me, next.language == config.language else { return try apply(next) }
            try next.save(to: paths.config)
            config = next
            arrangeTasks()
            tasks.refresh()
        } catch {
            speak(L("设置没存上，先检查一下设置文件的格式"))
        }
    }

    // MARK: 截图用

    func preview(bubble: BubbleMode, history: ChatHistory = ChatHistory(), draft: String? = nil, summary: WorkSummary = .empty, notice: ChatNotice? = nil,
                 peek: Peek? = nil, ask: ToolAsk? = nil, activity: String? = nil) {
        self.bubble = bubble
        self.history = history
        rawDraft = draft ?? ""
        self.summary = summary
        isReplying = draft != nil || ask != nil || activity != nil
        self.notice = notice
        desk.put(peek)
        self.ask = ask
        self.activity = activity
    }
}
