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
        abilities.onChange { [weak self] in
            self?.tasks.refresh()
            self?.renew()
        }
        tools.definitions = { [abilities, tasks] in ToolCatalog.definitions + tasks.tools + abilities.definitions }
        tools.jobFor = { [weak self] name, arguments in
            guard let self else { return nil }
            if let job = try await taskJob(name, arguments) { return (job, { [weak self] outcome, isCurrent in if outcome.isOutside, isCurrent { self?.meetOutside() } }) }
            guard let job = try abilities.job(name, arguments, hasOutsideContent: hasOutsideContent) else { return nil }
            let asked = history.messages.last { $0.role == .user }?.id
            return (job, { [weak self] outcome, isCurrent in self?.report(job, outcome, isCurrent: isCurrent, asked: asked) })
        }
    }

    /// 接下一件事、定时、查天气这些。要不要先问你由核心说了算；这段聊天里有外面来的内容时，可能是它在使唤她，问得更严。
    private func taskJob(_ name: String, _ arguments: JSONValue) async throws -> AbilityJob? {
        guard tasks.tools.contains(where: { $0.name == name }) else { return nil }
        // 卡片上写的和记下来的是同一份，看不见的字先去掉
        let order = JSONValue.object((arguments.fields ?? [:]).compactMapValues { value in (value.text ?? value.whole.map(String.init)).map { .string(ToolCall.visible($0)) } })
        let isTainted = hasOutsideContent
        let plan = try await tasks.check(name, order, isTainted: isTainted)
        return AbilityJob(question: plan.question, activity: plan.activity, isOutside: false) {} run: { [weak self, tasks] in
            let (outcome, note) = try await tasks.use(name, order, isTainted: isTainted)
            if let note { self?.remember(note: note) }
            // 到点去看日程时你可能不在，趁现在把系统的授权问好
            if name == "set_schedule", !outcome.isError, order["uses"]?.text?.contains("read_calendar") == true { Task { await self?.runner.askCalendar() } }
            return outcome
        } note: { _ in ("", .init(sent: "", got: "")) }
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
