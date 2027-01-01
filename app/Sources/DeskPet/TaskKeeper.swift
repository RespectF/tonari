import Foundation
import Observation
import PetCore

/// 你交代给她、她在后台办的事，和定好时间的事。怎么排、怎么记在共用核心里；这边只管给你看、替它动手、把你点的告诉它。
@MainActor
@Observable
final class TaskKeeper {
    /// 核心要桌宠这边做的
    struct Hands {
        /// 用哪个模型、她是谁、有哪些工具
        var prepare: () throws -> [String: JSONValue] = { [:] }
        var look: (_ step: TaskStep) throws -> TaskStep.Plan = { _ in TaskStep.Plan(question: nil, activity: "") }
        var run: (_ step: TaskStep) async throws -> TaskStep.Outcome = { _ in throw ToolError("不在这里处理") }
        var report: (HandedTask.Report) -> Void = { _ in }
        /// 到点叫你一声。`isTainted`：是聊天里有外面来的内容时定的
        var remind: (_ text: String, _ isTainted: Bool) -> Void = { _, _ in }
    }

    /// 没办完的，加上没办成、你还没收起来的
    private(set) var tasks: [HandedTask] = []
    /// 「定时」那一页；核心没在跑就没有
    private(set) var schedule: SchedulePage?
    /// 聊天时她多出来的几样：接下一件事、定时、查天气这些。核心没在跑就没有
    private(set) var tools: [ToolDefinition] = []

    @ObservationIgnored var hands = Hands()
    /// 告诉核心的：语言、每天几件、桌面上的是谁、到点要不要先问、另外有哪些工具能挑
    @ObservationIgnored var settings: () -> [String: JSONValue] = { [:] }
    /// 能不能交代变了
    @ObservationIgnored var onTools: (() -> Void)?
    /// 有一步等你点头，第一次见到时叫一次
    @ObservationIgnored var onNeedsYou: ((HandedTask) -> Void)?
    @ObservationIgnored private var seen: Set<String> = []
    @ObservationIgnored private var isOn = false
    /// 正在替它动手的，按步骤编号；`dropped` 是还没开始就叫停了的
    @ObservationIgnored private var acting: [String: Task<TaskStep.Outcome, any Error>] = [:]
    @ObservationIgnored private var dropped: Set<String> = []
    /// 核心换过几个了。上一个没做完的，不能接到这一个上
    @ObservationIgnored private var round = 0
    @ObservationIgnored private var isPreview = false
    @ObservationIgnored private let folder: URL
    @ObservationIgnored private let paths: PetPaths
    @ObservationIgnored private var core: SharedCore?

    /// `app` 是带着核心的那个 App；自检时换成打好的包
    init(paths: PetPaths, app: Bundle = .main) {
        folder = paths.tasks
        self.paths = paths
        core = SharedCore(app: app, folder: paths.coreHome, talk: CoreTalk { [weak self] in
            await self?.greeting ?? [:]
        } onTurn: { [weak self] hello in
            await self?.turned(hello)
        } answer: { [weak self] method, params in
            guard let self else { throw LinkError(.crashed) }
            return try await answer(method, params)
        })
    }

    var isAvailable: Bool { isPreview || core?.isBundled == true }
    var isBusy: Bool { tasks.contains { $0.state == .running } }
    var needsYou: Bool { tasks.contains { $0.ask != nil } }

    // MARK: 开关

    func start() {
        isOn = true
        core?.start()
    }

    /// 没办完的留着，下次打开接着办
    func stop() {
        isOn = false
        core?.stop()
        turned(nil)
    }

    /// 语言、每天几件、桌面上的人改了
    func refresh() { if !tools.isEmpty { tell("settings", settings()) } }

    private var greeting: [String: JSONValue] { settings().merging(["folder": .string(folder.path)]) { $1 } }

    private func turned(_ hello: JSONValue?) {
        let next = (hello?["tools"]?.list ?? []).compactMap(ToolDefinition.init)
        if hello == nil {
            (tasks, schedule) = ([], nil)
            dropAll()
        }
        defer { if hello != nil { refresh() } }
        guard next != tools else { return }
        tools = next
        onTools?()
    }

    // MARK: 核心来问的

    private func answer(_ method: String, _ params: JSONValue) async throws -> JSONValue {
        // 关了、换了人也已经花掉了，照记
        if method == "used" {
            if let record = UsageBook.Record(params) { UsageKeeper.add(record, to: paths) }
            return .null
        }
        guard isOn else { throw ToolError("后台已经关了") }
        // 刚换了人，核心还不知道：这件是上一位的，先不办
        let isAway = params["owner"]?.text.map { $0 != settings()["owner"]?["id"]?.text } ?? false
        if isAway, method == "prepare" { return .object(["isAway": .bool(true)]) }
        guard !isAway else { throw ToolError("桌面上已经换了人，这一步没做") }
        switch method {
        case "prepare": return .object(try hands.prepare())
        case "look":
            let plan = try hands.look(try TaskStep(params))
            return .object(["question": plan.question?.json ?? .null, "again": plan.again?.json ?? .null, "activity": .string(plan.activity)])
        case "drop":
            drop(params["step"]?.text ?? "")
            return .null
        case "run":
            let outcome = try await carryOut(try TaskStep(params))
            return .object(["text": .string(outcome.text), "label": outcome.label.map(JSONValue.string) ?? .null, "isError": .bool(outcome.isError), "isOutside": .bool(outcome.isOutside)])
        case "report":
            guard let report = HandedTask.Report(params) else { throw ToolError("看不懂的结果") }
            hands.report(report)
            return .null
        case "remind":
            guard let text = params["text"]?.text else { throw ToolError("没说要提醒什么") }
            hands.remind(text, params["isTainted"]?.flag ?? true)
            return .null
        case "changed":
            show((params["tasks"]?.list ?? []).compactMap(HandedTask.init))
            draw(params["schedule"])
            return .null
        default: throw ToolError("没有「\(method)」")
        }
    }

    /// 核心倒了、关了的时候，上一步可能还没停干净。等它停了再动手，免得两边一起做
    private func carryOut(_ step: TaskStep) async throws -> TaskStep.Outcome {
        let mine = round
        for earlier in acting.values { _ = await earlier.result }
        guard isOn, mine == round, dropped.remove(step.id) == nil else { throw ToolError("这件事已经停了") }
        let work = Task { try await hands.run(step) }
        acting[step.id] = work
        defer { acting[step.id] = nil }
        return try await work.value
    }

    private func drop(_ step: String) { if let work = acting[step] { work.cancel() } else { dropped.insert(step) } }

    private func dropAll() {
        round += 1
        dropped = []
        acting.values.forEach { $0.cancel() }
    }

    private func show(_ next: [HandedTask]) {
        guard next != tasks else { return }
        tasks = next
        for task in next {
            guard let ask = task.ask, seen.insert(ask.id).inserted else { continue }
            onNeedsYou?(task)
        }
    }

    private func draw(_ page: JSONValue?) {
        do {
            let next = try page?.decoded(SchedulePage.self)
            if next != schedule { schedule = next }
        } catch { Log.note("定时那一页看不懂：\(error)") }
    }

    // MARK: 你和她说的

    /// 要上网查城市、天气的，最多连着问三次，每次八秒
    private static let patience = Duration.seconds(30)

    /// 核心说不行的，把原因原样给出来
    private func ask(_ method: String, _ params: [String: JSONValue], orElse excuse: String) async throws -> JSONValue {
        do {
            guard isOn, let result = try await core?.ask(method, params, patience: Self.patience) else { throw ToolError(excuse) }
            return result
        } catch let error as LinkError where error.trouble == .refused { throw ToolError(error.message) } catch is LinkError { throw ToolError(excuse) }
    }

    /// 聊天时她要用那几样工具，先看要不要弹卡片
    func check(_ name: String, _ arguments: JSONValue, isTainted: Bool) async throws -> (question: ToolQuestion?, activity: String) {
        let plan = try await ask("check", ["name": .string(name), "args": arguments, "isTainted": .bool(isTainted)], orElse: Self.closed)
        return (plan["question"].flatMap(ToolQuestion.init), plan["activity"]?.text ?? "")
    }

    private static let closed = "后台没开起来，先别接，让对方过一会儿再说"

    /// 「定时」那一页上的操作
    @discardableResult
    func arrange(_ action: String, _ more: [String: JSONValue] = [:]) async throws -> JSONValue {
        try await ask("arrange", more.merging(["action": .string(action)]) { $1 }, orElse: L("后台没开起来，过一会儿再试"))
    }

    /// 编程助手跑完了一件
    func worked(project: String, seconds: Double) { if !tools.isEmpty { tell("worked", ["project": .string(project), "seconds": .number(seconds)]) } }

    /// `note` 是要在聊天里留的一行
    func use(_ name: String, _ arguments: JSONValue, isTainted: Bool) async throws -> (outcome: AbilityJob.Outcome, note: String?) {
        let result = try await ask("use", ["name": .string(name), "args": arguments, "isTainted": .bool(isTainted)], orElse: Self.closed)
        guard let text = result["text"]?.text else { throw ToolError(Self.closed) }
        // 没说清楚的，按带着外面的内容算
        return (AbilityJob.Outcome(text: text, plain: text, isError: result["isError"]?.flag == true, isOutside: result["isOutside"]?.flag ?? true), result["note"]?.text)
    }

    func answer(_ isAllowed: Bool, to task: HandedTask, isAlways: Bool = false) {
        guard let ask = task.ask else { return }
        answer(!isAllowed ? "declined" : isAlways ? "always" : "allowed", task: task.id, ask: ask.id)
    }

    /// 点一下气泡就算点头的
    func agree(to nod: SpeechNote.Nod) { answer("allowed", task: nod.task, ask: nod.ask) }

    private func answer(_ answer: String, task: String, ask: String) { tell("answer", ["id": .string(task), "call": .string(ask), "answer": .string(answer)]) }

    func cancel(_ task: HandedTask) { tell("stop", ["id": .string(task.id)]) }
    func retry(_ task: HandedTask) { tell("retry", ["id": .string(task.id)]) }
    /// 这个角色删掉了，她手上没办完的也不办了
    func forget(_ character: String) { if !tools.isEmpty { tell("forget", ["owner": .string(character)]) } }
    func dismiss(_ task: HandedTask) { tell("dismiss", ["id": .string(task.id)]) }

    /// 没送到也不要紧：核心起来后会把最新的样子再发一遍，卡片还在，你再点一次
    private func tell(_ method: String, _ params: [String: JSONValue]) {
        Task { do { try await core?.ask(method, params) } catch { Log.note("没告诉到核心（\(method)）：\(error)") } }
    }

    func preview(_ tasks: [HandedTask], schedule: SchedulePage? = nil) { (self.tasks, self.schedule, isPreview) = (tasks, schedule, true) }
}

/// 办事时的一步：要用哪个工具、参数是什么。
struct TaskStep {
    /// 要不要问你。`again` 是不用问、但会改东西的，正好断在动手那一下时拿它问
    struct Plan {
        let question: ToolQuestion?
        var again: ToolQuestion?
        let activity: String
    }

    struct Outcome {
        let text: String
        /// 记录里的那一行；不给就用卡片标题
        var label: String?
        var isError = false
        /// 带回来的是不是外面的内容
        var isOutside = false
    }

    let id: String
    let name: String
    let arguments: JSONValue
    /// 这件事办到现在碰过外面的内容
    let isTainted: Bool
    /// 她提出来的时间，你可能过很久才点头
    let askedAt: Date
    /// 你点过头的那张卡片；没问过就没有
    let approved: ToolQuestion?
    let isAlways: Bool

    init(_ params: JSONValue) throws {
        guard let name = params["name"]?.text else { throw ToolError("没说用哪个工具") }
        (id, self.name, arguments) = (params["step"]?.text ?? "", name, params["args"] ?? .object([:]))
        // 没说清楚的，按碰过外面的内容算
        (isTainted, isAlways) = (params["isTainted"]?.flag ?? true, params["isAlways"]?.flag == true)
        askedAt = params["at"]?.whole.map { Date(timeIntervalSince1970: Double($0) / 1000) } ?? Date()
        approved = params["approved"].flatMap(ToolQuestion.init)
    }
}
