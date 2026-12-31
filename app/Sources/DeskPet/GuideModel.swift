import Foundation
import Observation
import PetCore

/// 新人引导走到哪一步、每一步填了什么。填的东西离开那一步就存，不用等走完。
@MainActor
@Observable
final class GuideModel {
    enum Step: Int, CaseIterable { case hello, person, brain, coders, you, ready }

    /// “测试连接”的进展；`reached` 是地址通了，还差选一个模型
    enum Trial: Equatable { case idle, running, reached(Int), connected, failed(String) }

    /// 要接的那几种命令行工具，装了哪个先用哪个
    private static let localKinds: [BrainKind] = [.claudeCode, .codex]
    private static let usualBreak = PetConfig().breakMinutes

    let controller: PetController
    let connector: CoderConnector
    /// 借设置窗那份草稿来填模型和密钥，存法完全一样；换了人就换一份新的
    private(set) var settings: SettingsModel
    private(set) var step = Step.hello
    private(set) var trial = Trial.idle
    private(set) var installed: Set<BrainKind> = []
    var name: String
    /// 走完、跳过或者关窗，都从这里收尾
    @ObservationIgnored var onFinish: (() -> Void)?

    /// 她试着说的那句话
    private var reply: String?
    /// 给谁挑过默认的接入方式；挑过就听你的，不再改
    @ObservationIgnored private var suggestedFor: String?
    /// 每次试一个编号；换了人、改了设置，迟到的结果不要
    @ObservationIgnored private var ticket = 0
    /// 正在试的那一份
    @ObservationIgnored private var trying: BrainConfig?
    /// 每种接法填过的，点别的看看再点回来还在
    @ObservationIgnored private var drafts: [BrainKind: BrainConfig] = [:]

    init(controller: PetController, connector: CoderConnector = CoderConnector()) {
        self.controller = controller
        self.connector = connector
        settings = SettingsModel(controller: controller)
        name = controller.config.me.name
    }

    /// 左边气泡里她说的话
    var words: String {
        switch step {
        case .hello: L("我会坐在你的屏幕边上，陪你聊天、写日记。编程助手跑完活，也会叫你一声。")
        case .person: L("就选我吧？")
        case .brain: reply ?? L("接上了我才说得出话。")
        case .coders: L("跑完了我叫你，你去歇会儿。")
        case .you: L("怎么称呼你？")
        case .ready: L("以后请多关照。")
        }
    }

    // MARK: 前后翻

    var isFirst: Bool { step == Step.allCases.first }
    var isLast: Bool { step == Step.allCases.last }

    func next() {
        guard let following = Step(rawValue: step.rawValue + 1) else { return finish(isDone: true) }
        move(to: following)
    }

    func back() { if let previous = Step(rawValue: step.rawValue - 1) { move(to: previous) } }

    private func move(to next: Step) {
        keep()
        step = next
        switch next {
        case .brain: suggestBrain()
        case .coders: connector.refresh()
        default: break
        }
    }

    /// 离开一步时把填的存下来
    private func keep() {
        switch step {
        case .brain: keepBrain()
        case .you: keepName()
        default: break
        }
    }

    /// `isDone` 为假是中途跳过
    func finish(isDone: Bool) {
        if isDone || step == .you { keep() }
        dropTrial()
        controller.updateConfig { $0.guided = true }
        onFinish?()
        guard isDone else { return }
        let name = controller.config.me.name
        controller.say(name.isEmpty ? L("安顿好了，以后请多关照") : L("安顿好了，{name}，以后请多关照", ["name": name]))
    }

    // MARK: 语言和人

    /// 换了语言，角色的名字、性格也跟着换
    func languageChanged() { settings.languageChanged() }

    /// 自带的几位；你要是正用着自己的图，也列出来
    var people: [CharacterPack] { settings.packs.filter { $0.isBuiltIn || $0.id == controller.config.character } }

    func pick(_ id: String) {
        guard id != controller.config.character else { return }
        controller.switchTo(id)
        dropTrial()
        settings = SettingsModel(controller: controller)
        drafts = [:]
    }

    // MARK: 接上模型

    var brain: BrainConfig { settings.draft.brain }

    func choose(_ kind: BrainKind) {
        guard brain.kind != kind else { return }
        drafts[brain.kind] = brain
        let preset = settings.pack.map(\.preset.brain).flatMap { $0.kind == kind ? $0 : nil }
        settings.draft.brain = drafts[kind] ?? preset ?? usual(kind)
        dropTrial()
    }

    private func usual(_ kind: BrainKind) -> BrainConfig {
        switch kind {
        case .claudeCode: BrainConfig(kind: kind, model: "sonnet")
        case .codex: BrainConfig(kind: kind)
        case .api: api(at: APIChat.providers.first?.baseURL ?? "")
        }
    }

    /// 角色预设里正好有用这一家的，把模型名也带上
    private func api(at address: String) -> BrainConfig {
        let preset = settings.packs.map(\.preset.brain).first { $0.kind == .api && $0.baseURL == address }
        return BrainConfig(kind: .api, model: preset?.model ?? "", baseURL: address)
    }

    /// 换服务商，原来的模型名多半用不上，一起换掉
    func use(provider address: String) { settings.draft.brain = api(at: address) }

    /// 改了要接的东西，之前试的就不算了
    func brainChanged() { if brain != trying { dropTrial() } }

    /// 试过的、正在试的都不要了
    private func dropTrial() {
        ticket += 1
        settings.cancelTrial()
        (trial, reply, trying) = (.idle, nil, nil)
    }

    /// 这样接她能不能说话：命令行的要装了，接口的要填全
    private var isUsable: Bool {
        brain.kind == .api ? APIChat.isFilled(brain, hasKey: hasKey) : brain.executable != nil
    }

    private var hasKey: Bool { settings.hasKey || !settings.newKey.isEmpty }

    /// 她现在这种能用就用现在这种，不然用装好了的，都没有就填接口。
    private func suggestBrain() {
        installed = Set(Self.localKinds.filter { BrainConfig(kind: $0).executable != nil })
        guard suggestedFor != settings.selected else { return }
        suggestedFor = settings.selected
        if !isUsable { choose(Self.localKinds.first(where: installed.contains) ?? .api) }
    }

    /// 真的说一句；成了就存上，她的话放进左边的气泡。
    func tryOut() {
        guard trial != .running else { return }
        dropTrial()
        settings.dismissNotice()
        settings.tidyAddress()
        (trial, trying) = (.running, brain)
        let (current, settings) = (ticket, settings)
        Task {
            do {
                if brain.kind == .api, brain.model.isEmpty || !hasKey, try await !findModel(current) { return }
                let words = try await settings.trial()
                guard current == ticket else { return }
                (trial, reply) = (.connected, words)
                if !settings.save(isSwitching: false) { trial = .failed(settings.notice?.text ?? "") }
            } catch {
                guard current == ticket else { return }
                trial = .failed(APIEngine.explain(error))
            }
        }
    }

    /// 没填模型名也能先看地址和密钥通不通：读一遍列表给你选。只有一个就直接用，返回真表示能接着试了
    private func findModel(_ current: Int) async throws -> Bool {
        let isLocal = APIChat.isLocal(try APIChat.base(brain.baseURL))
        guard hasKey || isLocal else { throw APIChat.Failure(L("先填上密钥，再测试")) }
        guard brain.model.isEmpty else { return true }
        let models = try await settings.loadModels()
        guard current == ticket else { return false }
        guard models.count == 1 else {
            trial = models.isEmpty ? .failed(L("这个接口没有给出模型列表，手动填一下")) : .reached(models.count)
            return false
        }
        settings.draft.brain.model = models[0]
        trying = brain
        return true
    }

    /// 没试也存；没装的、没填完的不存，免得把她原来那份换成用不了的。
    private func keepBrain() {
        guard settings.hasCharacterEdits, isUsable else { return }
        settings.save(isSwitching: false)
    }

    // MARK: 关于你

    private func keepName() {
        let typed = UserProfile(name: name).cleaned.name
        guard typed != controller.config.me.name else { return }
        controller.updateConfig { $0.me.name = typed }
    }

    var remindsBreaks: Bool {
        get { controller.config.breakMinutes > 0 }
        set { controller.updateConfig { $0.breakMinutes = newValue ? max(Self.usualBreak, $0.breakMinutes) : 0 } }
    }

    var writesDiary: Bool {
        get { controller.config.diary }
        set { controller.updateConfig { $0.diary = newValue } }
    }

    // MARK: 截图用

    func preview(_ step: Step, trial: Trial = .idle, reply: String? = nil, installed: Set<BrainKind> = [], kind: BrainKind? = nil) {
        if let kind { choose(kind) }
        (self.step, self.trial, self.reply, self.installed) = (step, trial, reply, installed)
    }
}
