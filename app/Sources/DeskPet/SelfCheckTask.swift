import AppKit
import PetCore

extension SelfCheck {
    /// 用真的模型走一遍「交代一件事」：说一句话 → 她接下来 → 后台查、写 → 该问的弹卡片 → 办完说一声。
    /// `--task <带核心的 App> <要说的话> [yes|no|quit|crash|switch]`：卡片一律同意、一律不用，
    /// 或第一张卡片出来时假装退出再打开、强行结束核心、换个角色再换回来。动手都是演练。
    static func handOver(_ rest: [String]) {
        guard rest.count >= 2, let app = Bundle(path: rest[0]) else { fail("要给带核心的 App 和一句话") }
        let choice = rest.count > 2 ? rest[2] : "yes"
        NSApplication.shared.setActivationPolicy(.prohibited)
        var controller = open(app)
        wait(10) { !controller.tasks.tools.isEmpty }
        guard !controller.tasks.tools.isEmpty else { fail("核心没起来") }
        let began = Date()
        func say(_ text: String) { print("[\(String(format: "%5.1f", Date().timeIntervalSince(began)))s] \(text)") }
        controller.openChat()
        controller.send(rest[1])
        wait(90) { !controller.isReplying }
        say("聊天回了：\(controller.history.messages.last?.text ?? "")")
        guard !controller.tasks.tasks.isEmpty || controller.history.messages.contains(where: { $0.trace != nil }) else { fail("她没有接下来") }
        // 她在后台办的时候，聊天不受影响
        controller.send("顺便问下，1 加 1 等于几？")
        var (last, answered) = ("", Set<String>())
        let end = Date().addingTimeInterval(75)
        while Date() < end, !controller.tasks.tasks.isEmpty {
            wait(0.2)
            guard let task = controller.tasks.tasks.first else { break }
            let now = "\(task.state) \(task.steps) \(task.activity ?? "") \(task.problem ?? "")"
            if now != last { say("后台：\(now)") }
            last = now
            guard let ask = task.ask, answered.insert(ask.id).inserted else { continue }
            say("卡片：\(ask.question.title)\n\(ask.question.detail)")
            if choice == "crash", answered.count == 1 {
                killCore()
                say("—— 强行结束核心 ——")
                wait(5) { controller.tasks.tasks.isEmpty }
                wait(15) { controller.tasks.needsYou }
                guard let again = controller.tasks.tasks.first(where: { $0.ask != nil }) else { fail("核心重新起来后卡片没了") }
                say("核心重新起来，卡片还在：\(again.ask?.question.title ?? "")")
                controller.tasks.answer(true, to: again)
            } else if choice == "quit", answered.count == 1 {
                controller.stop()
                say("—— 退出，再打开 ——")
                controller = open(app)
                answered = []
                wait(10) { controller.tasks.needsYou }
                guard controller.tasks.needsYou else { fail("重新打开后卡片没了") }
                answered = [ask.id, "再开"]
                guard let again = controller.tasks.tasks.first(where: { $0.ask != nil }) else { fail("卡片没了") }
                say("重新打开后卡片还在：\(again.ask?.question.title ?? "")")
                controller.tasks.answer(true, to: again)
            } else if choice == "switch", answered.count == 1 {
                turn(controller, to: "deepseek")
                wait(5) { controller.tasks.tasks.first?.state == .away }
                guard let away = controller.tasks.tasks.first, away.state == .away, away.ask == nil else { fail("换了人，卡片还在") }
                say("换成小鲸：\(away.activity ?? "")")
                turn(controller, to: CharacterStore.defaultID)
                wait(5) { controller.tasks.needsYou }
                guard let again = controller.tasks.tasks.first(where: { $0.ask != nil }) else { fail("换回来后卡片没了") }
                say("换回小克，卡片还在：\(again.ask?.question.title ?? "")")
                controller.tasks.answer(true, to: again)
            } else { controller.tasks.answer(choice != "no", to: task) }
        }
        wait(60) { !controller.isReplying }
        for message in controller.history.messages { print("\(message.role == .user ? "你" : "她")\(message.isNote ? "（记录）" : "")：\(message.text)" + (message.trace.map { "\n    \($0.got.replacingOccurrences(of: "\n", with: "\n    "))" } ?? "")) }
        controller.stop()
        guard controller.tasks.tasks.isEmpty else { fail("75 秒还没办完") }
        print("走完了")
    }

    private static func turn(_ controller: PetController, to character: String) {
        var next = controller.config
        next.character = character
        do { try controller.apply(next) } catch { fail(error.localizedDescription) }
    }

    private static func killCore() {
        var all = [pid_t](repeating: 0, count: 64)
        let count = Int(proc_listchildpids(getpid(), &all, Int32(all.count * MemoryLayout<pid_t>.size)))
        for pid in all.prefix(max(0, count)) {
            var name = [CChar](repeating: 0, count: 64)
            proc_name(pid, &name, 64)
            if String(cString: name) == "node" { kill(pid, SIGKILL) }
        }
    }

    private static func open(_ app: Bundle) -> PetController {
        do {
            let paths = PetPaths.standard
            try paths.prepare()
            let controller = PetController(paths: paths, runner: DryToolRunner(), core: app)
            controller.loadConfig()
            controller.start()
            return controller
        } catch { fail(error.localizedDescription) }
    }
}
