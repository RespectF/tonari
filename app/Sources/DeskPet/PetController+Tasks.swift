import Foundation
import PetCore

/// 交代的事和定时：核心在后台安排，要动手、要问你、要跟你说的都回到这里。
extension PetController {
    func handOver() {
        tasks.hands = TaskKeeper.Hands { [weak self] in
            try self?.taskSetting() ?? [:]
        } look: { [weak self] step in
            guard let self else { throw ToolError("正在退出") }
            return try job(for: step).plan
        } run: { [weak self] step in
            guard let self else { throw ToolError("正在退出") }
            return try await carryOut(step)
        } report: { [weak self] in
            self?.hear($0)
        } remind: { [weak self] in
            self?.ring("⏰ " + $0, isTainted: $1)
        }
        tasks.settings = { [weak self] in
            let table = Language.current == .zhHans ? nil : PetArt.assetsFolder.appending(path: "Languages/\(Language.current.rawValue).json").path
            guard let self, let pack else { return [:] }
            let owner: [String: JSONValue] = ["id": .string(pack.id), "name": .string(pack.sheet(with: config.changes[pack.id]).name)]
            // 用 Claude Code 订阅的，到点先问一声：官方只说额度给普通个人使用，没写自动跑算不算
            return ["words": table.map(JSONValue.string) ?? .null, "language": .string(Language.current.rawValue), "perDay": .integer(config.tasksPerDay), "owner": .object(owner), "asksFirst": .bool(sheet.brain.kind == .claudeCode),
                    "extras": .array(extras.map(\.json)), "proxy": .object(SystemProxy.environment().mapValues(JSONValue.string))]
        }
        tasks.onTools = { [weak self] in self?.renew() }
        tasks.onNeedsYou = { [weak self] task in
            guard let self, !config.quiet else { return }
            // 到点要不要办的，点一下气泡就算点头
            if let text = task.say, let ask = task.ask { say(text, seconds: 120, nod: task.needsCard ? nil : .init(task: task.id, ask: ask.id)) } else { say(L("「{title}」办到一半，要你点个头", ["title": task.title]), seconds: 40) }
        }
    }

    /// 定时的事里能挑的，核心自己没有的几样
    private var extras: [ScheduleChoice] { [ScheduleChoice(name: "read_calendar", label: L("看日程"), detail: L("系统「日历」里的日程，只看不改"))] + abilities.extras }

    /// 「动手帮忙」和后台办事都开着才让核心跑起来
    func arrangeTasks() { if config.tools, config.tasks { tasks.start() } else { tasks.stop() } }

    // MARK: 用哪个模型、她是谁

    private func taskSetting() throws -> [String: JSONValue] {
        let person: [String: JSONValue] = inSourceText {
            ["identity": .string(PromptBuilder.identity(sheet)), "card": config.me.card.map(JSONValue.string) ?? .null, "memories": .array((config.memory ? memory.book.lines : []).map(JSONValue.string)),
             "skills": .array(abilities.lines.map(JSONValue.string))]
        }.merging(["rule": Language.current.speakRule.map(JSONValue.string) ?? .null]) { $1 }
        let definitions = (ToolCatalog.taskDefinitions + abilities.definitions).map { JSONValue(any: $0.mcp) }
        let brain: [String: JSONValue] = ["kind": .string(sheet.brain.kind.rawValue), "model": .string(sheet.brain.model), "baseURL": .string(sheet.brain.baseURL)]
        return ["brain": .object(brain), "person": .object(person), "definitions": .array(definitions), "proxy": .object(SystemProxy.environment().mapValues(JSONValue.string))].merging(try access(to: sheet.brain)) { $1 }
    }

    /// 接口要密钥，命令行工具要程序位置、启动它的空文件夹和环境变量
    private func access(to brain: BrainConfig) throws -> [String: JSONValue] {
        guard brain.kind == .api else {
            guard let program = brain.executable else { throw ChatEngine.Failure.notFound(brain.kind.command) }
            return ["program": .string(program), "folder": .string(paths.chatHome.path), "environment": .object(ChatEngine.environment(beside: program, paths: paths).mapValues(JSONValue.string))]
        }
        let base = try APIChat.base(brain.baseURL)
        guard !brain.model.isEmpty else { throw APIChat.Failure(L("还没填模型名，在设置里填一下")) }
        let key = try KeyVault.read(APIChat.origin(of: base))
        guard key != nil || APIChat.isLocal(base) else { throw APIChat.Failure(L("还没填这个接口的密钥，在设置里填一下")) }
        return ["key": key.map(JSONValue.string) ?? .null]
    }

    // MARK: 动手

    private struct Job {
        let plan: TaskStep.Plan
        let run: @MainActor () async throws -> TaskStep.Outcome
        var always: @MainActor () throws -> Void = {}
    }

    /// 后台没有你看着，会留下东西的一律要问，不管这段时间有没有碰过外面的内容。
    private func job(for step: TaskStep) throws -> Job {
        if let job = try abilities.job(step.name, step.arguments, hasOutsideContent: step.isTainted) {
            return Job(plan: .init(question: job.question, again: job.again, activity: job.activity), run: {
                let outcome = try await job.run()
                return TaskStep.Outcome(text: outcome.text, label: job.note(outcome).text, isError: outcome.isError, isOutside: job.isOutside)
            }, always: job.always)
        }
        let call = try ToolCall(name: step.name, arguments: step.arguments.any as? [String: Any] ?? [:])
        let question = call.reminderQuestion(askedAt: step.askedAt) ?? call.question ?? errands.question(for: call)
        return Job(plan: .init(question: question, activity: call.activity)) { [weak self] in
            guard let self else { throw ToolError("正在退出") }
            return TaskStep.Outcome(text: try await handle(call.answered(at: clock(), askedAt: step.askedAt)), isOutside: call.bringsOutside)
        }
    }

    /// 核心说你点过头了也要对一遍：卡片得是同一张，没点过的不做。
    private func carryOut(_ step: TaskStep) async throws -> TaskStep.Outcome {
        let job = try job(for: step)
        if let question = job.plan.question {
            guard let approved = step.approved else { throw ToolError("这一步要先问过对方") }
            guard approved.isSame(as: question) else { throw ToolError("内容和对方点头时看到的不一样了，这次没做。重新来一遍，会再问对方") }
            if step.isAlways, question.canAlways { try job.always() }
        }
        return try await job.run()
    }

    // MARK: 说给你听

    /// 说过的话记进聊天，她也要知道自己说过；碰过外面内容的，之后的对话也算碰过。安静的时候只写不冒泡。
    private func hear(_ report: HandedTask.Report) {
        let reply = PromptBuilder.cleanReply(report.text)
        let text = report.isDone ? (reply.isEmpty ? L("「{title}」办完了", ["title": report.title]) : reply) : L("「{title}」没办成：{reason}", ["title": report.title, "reason": reply])
        if !report.steps.isEmpty {
            let words = ["title": report.title, "count": "\(report.steps.count)"]
            remember(note: "🗂 " + (report.isDone ? L("「{title}」有结果了，用了 {count} 步", words) : L("「{title}」停在第 {count} 步", words)), trace: .init(sent: OutsideResult.kept(report.brief), got: OutsideResult.kept(report.steps.joined(separator: "\n"))))
        }
        tellNews(text, title: report.title, isTainted: report.isTainted)
        if !config.quiet { say(text, seconds: 40) }
    }
}
