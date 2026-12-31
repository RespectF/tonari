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
        tools.definitions = { [abilities, tasks] in ToolCatalog.definitions + tasks.tools + abilities.definitions }
        tools.jobFor = { [weak self] name, arguments in
            guard let self else { return nil }
            if let job = taskJob(name, arguments) { return (job, { [weak self] outcome, isCurrent in if outcome.isOutside, isCurrent { self?.meetOutside() } }) }
            guard let job = try abilities.job(name, arguments, hasOutsideContent: hasOutsideContent) else { return nil }
            let asked = history.messages.last { $0.role == .user }?.id
            return (job, { [weak self] outcome, isCurrent in self?.report(job, outcome, isCurrent: isCurrent, asked: asked) })
        }
    }

    /// 接下一件事、看办到哪了、不办了。这段聊天里有外面来的内容时，可能是它在使唤她，先问你。
    private func taskJob(_ name: String, _ arguments: JSONValue) -> AbilityJob? {
        guard tasks.tools.contains(where: { $0.name == name }) else { return nil }
        // 卡片上写的和记下来的是同一份，看不见的字先去掉
        let order = (arguments.fields ?? [:]).compactMapValues { $0.text.map(ToolCall.visible) }
        let detail = [order["title"], order["brief"]].compactMap(\.self).joined(separator: "\n")
        // 刚找过文件的也算：文件名是别人起的，也可能藏着使唤她的话
        let isTainted = hasOutsideContent || tools.hasBroughtOutside
        let question = name == "start_task" && isTainted ? ToolQuestion(title: L("在后台办一件事"), detail: detail) : nil
        return AbilityJob(question: question, activity: L("正在记下来…"), isOutside: false) {} run: { [tasks] in
            try await tasks.use(name, .object(order.mapValues(JSONValue.string)), isTainted: isTainted)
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
