import AppKit
import Observation
import PetCore
import UniformTypeIdentifiers

/// 设置窗口的草稿；点保存才真正生效。
@MainActor
@Observable
final class SettingsModel {
    struct Notice: Equatable {
        let text: String
        var isError = false
    }

    let controller: PetController
    private(set) var packs: [CharacterPack]
    private(set) var selected: String
    /// 正在改的这个角色
    var draft: CharacterSheet
    /// 新填的密钥；空着表示沿用已存的
    var newKey: String {
        get { newKeys[selected] ?? "" }
        set { newKeys[selected] = newValue.isEmpty ? nil : newValue }
    }
    /// 每个角色填了还没保存的密钥，换着看不会丢
    private var newKeys: [String: String] = [:]
    /// 正在填的“关于我”；年龄先按文字收着，填错了也能看见
    var me: UserProfile
    var ageText: String
    private(set) var models: [String] = []
    private(set) var notice: Notice?
    private(set) var isBusy = false

    @ObservationIgnored private var portraits: [String: CGImage] = [:]
    private var changes: [String: CharacterChanges]
    @ObservationIgnored private let probe: ModelTask

    init(controller: PetController) {
        self.controller = controller
        packs = controller.packs
        selected = controller.config.character
        draft = controller.sheet
        changes = controller.config.changes
        me = controller.config.me
        ageText = controller.config.me.age.map(String.init) ?? ""
        probe = ModelTask(paths: controller.paths)
    }

    var pack: CharacterPack? { packs.first { $0.id == selected } }
    var isCurrent: Bool { selected == controller.config.character }
    func name(of pack: CharacterPack) -> String { pack.id == selected ? draft.name : pack.sheet(with: changes[pack.id]).name }

    /// 换到别的页，上一页的提示就不用留着了
    func dismissNotice() { notice = nil }

    func select(_ id: String) {
        guard id != selected else { return }
        keepDraft()
        selected = id
        draft = pack?.sheet(with: changes[id]) ?? draft
        resetFields()
    }

    private func resetFields() { (models, notice) = ([], nil) }

    private func keepDraft() { changes = editedChanges }

    /// 加上正在改的这个角色
    private var editedChanges: [String: CharacterChanges] {
        guard let pack else { return changes }
        let real = CharacterChanges(from: draft, comparedTo: pack.preset)
        return changes.merging([pack.id: real]) { $1 }.filter { !$0.value.isEmpty }
    }

    /// 改了还没保存的有谁；只是点开别的角色看看不算
    var editedNames: [String] {
        let (saved, edited) = (controller.config.changes, editedChanges)
        func isEdited(_ id: String) -> Bool { newKeys[id] != nil || (edited[id] ?? CharacterChanges()) != (saved[id] ?? CharacterChanges()) }
        return packs.filter { isEdited($0.id) }.map(name)
    }

    var hasCharacterEdits: Bool { !editedNames.isEmpty }
    var hasEdits: Bool { hasCharacterEdits || hasProfileEdits }

    /// 名字、性格、模型都回到预设。
    func restorePreset() {
        guard let pack else { return }
        draft = pack.preset
        newKey = ""
        resetFields()
    }

    /// 保存；`isSwitching` 为真时顺便让选中的人上桌面。返回存没存上。
    @discardableResult
    func save(isSwitching: Bool = true) -> Bool {
        do {
            keepDraft()
            if packs.contains(where: { $0.sheet(with: changes[$0.id]).name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) { throw ToolError("名字不能空着") }
            for id in newKeys.keys { try storeKey(of: id) }
            // 填了密钥又改用命令行的，那份用不上
            newKeys = [:]
            var next = controller.config
            if isSwitching { next.character = selected }
            next.changes = changes
            try controller.apply(next)
            changes = controller.config.changes
            notice = Notice(text: isSwitching ? "已保存，\(draft.name)在桌面上了" : "已保存")
            return true
        } catch {
            notice = Notice(text: error.localizedDescription, isError: true)
            return false
        }
    }

    // MARK: 关于我

    var isAgeWrong: Bool { (try? UserProfile.age(from: ageText)) == nil && !ageText.trimmingCharacters(in: .whitespaces).isEmpty }
    var isProfileBlank: Bool { me.name.isEmpty && me.about.isEmpty && ageText.isEmpty }
    var hasProfileEdits: Bool {
        isAgeWrong || me.name.count > UserProfile.maxName || me.about.count > UserProfile.maxAbout || typedProfile != controller.config.me
    }

    private var typedProfile: UserProfile { UserProfile(name: me.name, age: try? UserProfile.age(from: ageText), about: me.about).cleaned }

    func clearProfile() { (me, ageText, notice) = (UserProfile(), "", nil) }

    /// 关窗时用：改过的都存，不换人。
    func saveEverything() -> Bool { (!hasProfileEdits || saveProfile()) && (!hasCharacterEdits || save(isSwitching: false)) }

    /// 返回存没存上；填得不对就说清楚哪里不对，不悄悄改。
    @discardableResult
    func saveProfile() -> Bool {
        do {
            _ = try UserProfile.age(from: ageText)
            if me.name.count > UserProfile.maxName { throw ToolError("名字最多 \(UserProfile.maxName) 个字") }
            if me.about.count > UserProfile.maxAbout { throw ToolError("描述最多 \(UserProfile.maxAbout) 字，现在多了 \(me.about.count - UserProfile.maxAbout) 字") }
            var next = controller.config
            next.me = typedProfile
            try controller.apply(next)
            me = controller.config.me
            ageText = me.age.map(String.init) ?? ""
            notice = Notice(text: me.isEmpty ? "已清空，她们不知道你是谁了" : me.name.isEmpty ? "已保存" : "记住了，\(me.name)")
            return true
        } catch {
            notice = Notice(text: error.localizedDescription, isError: true)
            return false
        }
    }

    // MARK: 模型接口

    var hasKey: Bool { (try? APIChat.base(draft.brain.baseURL)).map { KeyVault.has(APIChat.origin(of: $0)) } ?? false }

    /// 刚填的密钥是给原来那个地址的，换了地址就得重填。
    func addressChanged(from old: String, to new: String) {
        let origin = { (try? APIChat.base($0)).map(APIChat.origin) }
        guard !newKey.isEmpty, let before = origin(old), before != origin(new) else { return }
        newKey = ""
        notice = Notice(text: "接口地址变了，密钥要重新填")
    }

    /// 把填好的密钥存进钥匙串；没填就什么也不做。
    private func storeKey(of id: String) throws {
        let sheet = id == selected ? draft : packs.first { $0.id == id }?.sheet(with: changes[id])
        guard let brain = sheet?.brain, brain.kind == .api else { return }
        let base = try APIChat.base(brain.baseURL)
        if id == selected { draft.brain.baseURL = base.absoluteString }
        guard let key = newKeys[id]?.trimmingCharacters(in: .whitespacesAndNewlines), !key.isEmpty else { return }
        try KeyVault.save(key, for: APIChat.origin(of: base))
        newKeys[id] = nil
        controller.forgetKey()
    }

    func removeKey() {
        do {
            try KeyVault.delete(APIChat.origin(of: APIChat.base(draft.brain.baseURL)))
            newKey = ""
            controller.forgetKey()
            notice = Notice(text: "密钥已从钥匙串删除")
        } catch {
            notice = Notice(text: error.localizedDescription, isError: true)
        }
    }

    func fetchModels() {
        run { [self] in
            try storeKey(of: selected)
            let base = try APIChat.base(draft.brain.baseURL)
            models = try await APIEngine.models(at: base, key: try KeyVault.read(APIChat.origin(of: base)))
            return Notice(text: models.isEmpty ? "对方没有给出模型列表，直接填名字就行" : "找到 \(models.count) 个模型，在右边选")
        }
    }

    /// 真的说一句话，确认能通。
    func tryOut() {
        run { [self] in
            try storeKey(of: selected)
            let reply = try await withCheckedThrowingContinuation { continuation in
                probe.ask("跟我打个招呼，一句话就好。", system: PromptBuilder.systemPrompt(draft, tools: false, history: ChatHistory()), brain: draft.brain) { continuation.resume(with: $0) }
            }
            return Notice(text: "通了。\(draft.name)：\(PromptBuilder.cleanReply(reply))")
        }
    }

    private func run(_ work: @escaping () async throws -> Notice) {
        guard !isBusy else { return }
        (isBusy, notice) = (true, nil)
        Task {
            do { notice = try await work() } catch { notice = Notice(text: APIEngine.explain(error), isError: true) }
            isBusy = false
        }
    }

    // MARK: 自己的形象

    func addCharacter() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.message = "选一张人物图：最好是全身、背景干净。不是透明底也行，会在本机自动抠图，不上传。"
        panel.prompt = "用这张"
        guard panel.runModal() == .OK, let file = panel.url else { return }
        let brain = draft.brain, folder = controller.paths.characters
        run { [self] in
            let id = try await Task.detached { try CharacterMaker.create(name: "新朋友", image: file, brain: brain, in: folder) }.value
            packs = PetArt.characters(custom: folder)
            select(id)
            return Notice(text: "形象做好了。给她起个名字、写写性格，再点保存")
        }
    }

    func revealCharacter() { if let pack { NSWorkspace.shared.open(pack.folder) } }

    /// 放进废纸篓，后悔了还能捡回来。
    func removeCharacter() {
        guard let pack, !pack.isBuiltIn else { return }
        do {
            try FileManager.default.trashItem(at: pack.folder, resultingItemURL: nil)
            // 只去掉这一个，别人没保存的改动不动
            var next = controller.config
            next.changes[pack.id] = nil
            if isCurrent { next.character = CharacterStore.defaultID }
            try controller.apply(next)
            (changes[pack.id], newKeys[pack.id]) = (nil, nil)
            packs = PetArt.characters(custom: controller.paths.characters)
            selected = CharacterStore.defaultID
            draft = self.pack?.sheet(with: changes[selected]) ?? draft
            resetFields()
        } catch {
            notice = Notice(text: "没删掉：\(error.localizedDescription)", isError: true)
        }
    }

    // MARK: 记忆

    /// 刚忘掉的那条，手滑了还能捡回来
    private(set) var forgotten: MemoryNote?

    func changeMemory(_ edit: (MemoryBook) -> MemoryBook) {
        (forgotten, notice) = (nil, nil)
        do { try controller.memory.edit(edit) } catch { notice = Notice(text: error.localizedDescription, isError: true) }
    }

    func forget(_ note: MemoryNote) {
        changeMemory { $0.removing(note.id) }
        if notice == nil { forgotten = note }
    }

    func undoForget() {
        guard let note = forgotten else { return }
        changeMemory { $0.adding(note.text, at: note.date) }
    }

    /// 返回收没收下；没收下的，打的字先留着
    func add(_ text: String) -> Bool {
        let before = controller.memory.book
        changeMemory { $0.adding(text, at: Date()) }
        if controller.memory.book != before { return true }
        if notice == nil { notice = Notice(text: "这条已经记着了", isError: true) }
        return false
    }

    /// 改不成（空了或太长）返回 false，让那一格变回原样
    func rewrite(_ note: MemoryNote, as text: String) -> Bool {
        // 这一行可能是因为刚被删掉才收尾的
        guard controller.memory.book.notes.contains(where: { $0.id == note.id }), MemoryBook.clean(text) != note.text else { return false }
        changeMemory { $0.updating(note.id, to: text) }
        guard controller.memory.book.notes.first(where: { $0.id == note.id })?.text == note.text else { return true }
        if notice == nil { notice = Notice(text: "没改：每条最多 \(MemoryBook.maxLength) 字，也不能是空的", isError: true) }
        return false
    }

    func stopCaring(about id: Int) {
        do { try controller.care.remove(id) } catch { notice = Notice(text: error.localizedDescription, isError: true) }
    }

    // MARK: 日常和工作提醒

    func change(_ edit: (inout PetConfig) -> Void) { controller.updateConfig(edit) }

    /// 每个编程助手最近一次报信
    func heardFrom() -> [String: String] {
        let now = controller.clock()
        return ((try? StatusStore.load(from: controller.paths.sessions, now: now)).map { StatusStore.heard(from: $0, now: now) }) ?? [:]
    }

    /// 打字时整页会反复重画，立绘只读一次
    func portrait(of pack: CharacterPack) -> CGImage? {
        if let known = portraits[pack.id] { return known }
        let image = PetArt.image(.stand, in: pack.folder)
        portraits[pack.id] = image
        return image
    }

    func preview(selecting id: String, notice: Notice? = nil) {
        select(id)
        self.notice = notice
    }
}
