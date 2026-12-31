import Foundation
import PetCore

/// 「动手帮忙」开没开。先建好 `Abilities` 才有控制器，所以晚一点再接上
@MainActor
final class Switches {
    var canAct: () -> Bool = { false }
}

/// 外接的工具和教过的做法。
extension PetController {
    func learn() {
        abilities.onChange { [weak self] in self?.renew() }
        tools.definitions = { [abilities] in ToolCatalog.definitions + abilities.definitions }
        tools.jobFor = { [weak self] name, arguments in
            guard let self, let job = try abilities.job(name, arguments, hasOutsideContent: hasOutsideContent) else { return nil }
            let asked = history.messages.last { $0.role == .user }?.id
            return (job, { [weak self] outcome, isCurrent in self?.report(job, outcome, isCurrent: isCurrent, asked: asked) })
        }
    }

    /// 做完在聊天里留一行，点开能看发了什么、收到什么。
    private func report(_ job: AbilityJob, _ outcome: AbilityJob.Outcome, isCurrent: Bool, asked: UUID?) {
        if job.isOutside, isCurrent { meetOutside() }
        // 等的时候换了人、清空了聊天，你那句话已经不在这里，就不往里记
        guard history.messages.contains(where: { $0.id == asked }) else { return }
        let note = job.note(outcome)
        remember(note: note.text, trace: note.trace)
    }
}
