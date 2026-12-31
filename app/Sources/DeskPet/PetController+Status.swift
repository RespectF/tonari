import AppKit
import PetCore

/// 只是读一读状态、不改状态的那些，从 `PetController` 里分出来。
extension PetController {
    var avatar: CGImage? { wardrobe.avatar }
    var outfit: Outfit? { wardrobe.outfit }
    var closet: [Outfit] { wardrobe.closet }
    var outfitChoice: OutfitChoice { wardrobe.choice(config.outfit) }
    func refreshCloset() { wardrobe.refresh(pack) }

    /// 聊天窗里名字下面那行小字
    var statusLine: String {
        if isReplying { return activity ?? (ask != nil ? L("等你点头") : draft.isEmpty ? L("正在想……") : L("正在说……")) }
        if isSulky { return L("还在赌气，哄哄她") }
        if tasks.needsYou { return L("等你点头") }
        if let task = tasks.tasks.first(where: { $0.state == .running }) { return L("在后台办「{title}」", ["title": task.title]) }
        return summary.news ?? L("在旁边陪着你")
    }

    func systemPrompt(history: ChatHistory) -> String {
        PromptBuilder.systemPrompt(sheet, tools: config.tools, hasOutside: abilities.definitions.contains(where: \.isOutside), skills: abilities.lines, history: history, memories: config.memory ? memory.book.lines : [],
                                   followUps: config.care ? care.book.lines : nil, diary: diary.latest, me: config.me)
    }

    func revealDiary() {
        let folder = paths.diary(of: config.character)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        NSWorkspace.shared.open(folder)
    }

    func quitByUser() {
        if !FileManager.default.createFile(atPath: paths.quitFlag.path, contents: nil) {
            Log.note("退出标记写入失败，下次开会话可能会自动出现")
        }
        NSApp.terminate(nil)
    }
}
