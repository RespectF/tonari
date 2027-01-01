import Foundation
@testable import PetCore
import Synchronization
import Testing

private let main = URL(fileURLWithPath: #filePath).appending(path: "../../../../core/src/main.js").standardizedFileURL.path
private let node = ToolLocator.find("node")
private let quick = CoreKeeper.Pace(beat: .milliseconds(60), recheck: .milliseconds(20), patience: .milliseconds(400), waits: [.milliseconds(20), .milliseconds(20), .milliseconds(20)])

private final class Notes: Sendable {
    private let lines = Mutex<[String]>([])
    func add(_ line: String) { lines.withLock { $0.append(line) } }
    var all: [String] { lines.withLock { $0 } }
}

private func isAlive(_ pid: Int) -> Bool { kill(pid_t(pid), 0) == 0 }

/// 等到条件成立，最多五秒
private func eventually(_ isTrue: @Sendable () async -> Bool) async -> Bool {
    for _ in 0..<250 {
        if await isTrue() { return true }
        try? await Task.sleep(for: .milliseconds(20))
    }
    return false
}

private extension CoreKeeper {
    var pid: Int? { if case let .running(pid) = state { pid } else { nil } }

    /// 等它跑起来；`old` 是上一个，要换成新的才算
    nonisolated func settled(after old: Int? = nil) async -> Int? {
        _ = await eventually { if let pid = await self.pid { pid != old } else { false } }
        return await pid
    }
}

private func keeper(script: String = main, program: String? = nil, pace: CoreKeeper.Pace = quick, notes: Notes = Notes(), talk: CoreTalk = CoreTalk { ["folder": .string(emptyFolder()), "perDay": .integer(3)] }) -> CoreKeeper {
    CoreKeeper(CoreOrder(node: program ?? node ?? "node", script: script, folder: FileManager.default.temporaryDirectory), talk: talk, pace: pace, log: notes.add)
}

private func emptyFolder() -> String { FileManager.default.temporaryDirectory.appending(path: "linzhuo-tasks-\(UUID().uuidString)").path }

/// 临时写一段假核心
private func fake(_ code: String) throws -> String {
    let file = FileManager.default.temporaryDirectory.appending(path: "linzhuo-core-\(UUID().uuidString).mjs")
    try Data(code.utf8).write(to: file)
    return file.path
}

@Suite("核心：重启节奏")
struct RestartPlanTests {
    @Test("越失败隔得越久，次数用完就不拉了")
    func growing() {
        let first = RestartPlan(waits: [.seconds(1), .seconds(5)]).afterRunning(.zero)
        let second = first.next.afterRunning(.seconds(3))
        #expect([first.wait, second.wait, second.next.afterRunning(.zero).wait] == [.seconds(1), .seconds(5), nil])
    }

    @Test("稳稳跑过十分钟，之前的失败就不算了")
    func forgiving() {
        let tired = RestartPlan(waits: [.seconds(1)]).afterRunning(.zero).next
        #expect(tired.afterRunning(.seconds(599)).wait == nil)
        #expect(tired.afterRunning(.seconds(600)).wait == .seconds(1))
    }
}

@Suite("核心：启动和看护", .enabled(if: node != nil), .serialized)
struct CoreKeeperTests {
    @Test("起得来，问得到，停得掉")
    func life() async throws {
        let keeper = keeper()
        await keeper.start()
        let pid = try #require(await keeper.settled())
        try await Task.sleep(for: .milliseconds(300))
        #expect(await keeper.pid == pid)
        keeper.quit()
        #expect(!isAlive(pid))
        #expect(await eventually { await keeper.state == .off })
    }

    @Test("被强行结束后换一个新的")
    func crash() async throws {
        let keeper = keeper()
        await keeper.start()
        let old = try #require(await keeper.settled())
        kill(pid_t(old), SIGKILL)
        let new = try #require(await keeper.settled(after: old))
        #expect(new != old && isAlive(new))
        keeper.quit()
    }

    @Test("卡住不回话的，停掉换一个新的")
    func hang() async throws {
        let keeper = keeper()
        await keeper.start()
        let old = try #require(await keeper.settled())
        kill(pid_t(old), SIGSTOP)
        let new = try #require(await keeper.settled(after: old))
        #expect(new != old)
        // 新的起来时，旧的必须已经没了
        #expect(!isAlive(old))
        keeper.quit()
    }

    @Test("只漏了一次回话，不算卡住")
    func hiccup() async throws {
        let keeper = keeper(pace: CoreKeeper.Pace(beat: .milliseconds(60), recheck: .milliseconds(300), patience: .milliseconds(400), waits: [.milliseconds(20)]))
        await keeper.start()
        let pid = try #require(await keeper.settled())
        kill(pid_t(pid), SIGSTOP)
        try await Task.sleep(for: .milliseconds(600))
        kill(pid_t(pid), SIGCONT)
        try await Task.sleep(for: .milliseconds(600))
        #expect(await keeper.pid == pid)
        keeper.quit()
    }

    @Test("说法对不上、一启动就退出的，试几次就放弃；睡醒了再给机会", arguments: ["process.stdin.once('data', () => console.log('{\"id\":1,\"result\":{\"protocol\":99,\"pid\":1}}'))", "process.exit(3)"])
    func hopeless(code: String) async throws {
        let (script, notes) = (try fake(code), Notes())
        defer { try? FileManager.default.removeItem(atPath: script) }
        let keeper = keeper(script: script, notes: notes)
        await keeper.start()
        #expect(await eventually { await keeper.state == .gaveUp })
        #expect(notes.all.count == 4)
        await keeper.woke()
        #expect(await eventually { notes.all.count == 8 })
        keeper.quit()
    }

    @Test("说法对不上时，每次重试之间真的等够了")
    func patience() async throws {
        let script = try fake("process.stdin.once('data', () => console.log('{\"id\":1,\"result\":{\"protocol\":99,\"pid\":1}}'))")
        defer { try? FileManager.default.removeItem(atPath: script) }
        let keeper = keeper(script: script, pace: CoreKeeper.Pace(patience: .seconds(2), waits: [.milliseconds(400), .milliseconds(400), .milliseconds(400)]))
        let began = ContinuousClock.now
        await keeper.start()
        #expect(await eventually { await keeper.state == .gaveUp })
        #expect(began.duration(to: .now) >= .milliseconds(1200))
    }

    @Test("它自己退出时，把它最后说的话记下来")
    func lastWords() async throws {
        let (script, notes) = (try fake("process.stdin.once('data', () => { console.log(JSON.stringify({ id: 1, result: { protocol: 4, pid: process.pid } })); setTimeout(() => { throw new Error('磁盘满了') }, 50) })"), Notes())
        defer { try? FileManager.default.removeItem(atPath: script) }
        let keeper = keeper(script: script, pace: CoreKeeper.Pace(beat: .seconds(3600), waits: [.seconds(3600)]), notes: notes)
        await keeper.start()
        #expect(await eventually { notes.all.contains { $0.contains("磁盘满了") } })
        keeper.quit()
    }

    @Test("睡醒时马上问一声，不等到点")
    func wake() async throws {
        let keeper = keeper(pace: CoreKeeper.Pace(beat: .seconds(3600), recheck: .milliseconds(20), patience: .milliseconds(200), waits: [.milliseconds(20)]))
        await keeper.start()
        let old = try #require(await keeper.settled())
        kill(pid_t(old), SIGSTOP)
        await keeper.woke()
        let new = try #require(await keeper.settled(after: old))
        #expect(new != old)
        keeper.quit()
    }

    @Test("没有这个程序，不会一直折腾")
    func missing() async {
        let keeper = keeper(program: "/没有/node")
        await keeper.start()
        #expect(await eventually { await keeper.state == .gaveUp })
    }

    @Test("环境变量只给必要的")
    func environment() {
        let order = CoreOrder(node: "", script: "", folder: URL(fileURLWithPath: "/"), environment: ["HOME": "/Users/x", "NODE_OPTIONS": "--inspect", "API_KEY": "秘密"])
        #expect(order.environment == ["HOME": "/Users/x", "PATH": "/usr/bin:/bin", "NODE_USE_SYSTEM_CA": "1"])
    }

    @Test("两边互相问：交代一件事，它来要模型设置，要不到就说没办成")
    func handOver() async throws {
        let (notes, place) = (Notes(), emptyFolder())
        let talk = CoreTalk { ["folder": .string(place), "perDay": .integer(1)] } onTurn: { hello in
            notes.add(hello.map { "起来了 " + ($0["tools"]?.list ?? []).compactMap(ToolDefinition.init).map(\.name).joined(separator: " ") } ?? "倒了")
        } answer: { method, params in
            if method == "prepare" { throw ToolError("还没填密钥") }
            if method == "report", let report = HandedTask.Report(params) { notes.add("\(report.title) \(report.isDone) \(report.text)") }
            if method == "changed", let task = (params["tasks"]?.list ?? []).compactMap(HandedTask.init).first, task.state == .failed { notes.add("看得到：\(task.problem ?? "")") }
            return .null
        }
        let keeper = keeper(talk: talk)
        await #expect(throws: LinkError.self) { try await keeper.ask("use") }
        await keeper.start()
        _ = try #require(await keeper.settled())
        #expect(await eventually { notes.all.contains("起来了 start_task check_tasks stop_task set_schedule list_schedules stop_schedule get_weather work_log") })
        let order: [String: JSONValue] = ["name": .string("start_task"), "args": .object(["title": .string("周报"), "brief": .string("写一篇")])]
        #expect(try await keeper.ask("use", order)["isError"] == .bool(false))
        #expect(await eventually { notes.all.contains("周报 false 还没填密钥") && notes.all.contains("看得到：还没填密钥") })
        #expect(try await keeper.ask("use", order)["text"]?.text?.contains("到上限") == true)
        keeper.quit()
        #expect(await eventually { notes.all.contains("倒了") })
    }
}

@Suite("交代的事：两边传的东西")
struct HandedTaskTests {
    @Test("等点头的卡片原样传过来，再原样传回去")
    func card() throws {
        let question = ToolQuestion(title: "写进备忘录", detail: "三点", to: "会发给：a.cn", canAlways: true, mark: "m")
        #expect(ToolQuestion(question.json) == question && question.isSame(as: question))
        #expect(!question.isSame(as: ToolQuestion(title: "写进备忘录", detail: "三点", to: "会发给：a.cn", canAlways: true, mark: "换了")))
        var ask = try #require(question.json.fields)
        ask["id"] = .string("c1")
        let task = try #require(HandedTask(.object(["id": .string("t1"), "title": .string("周报"), "state": .string("waiting"), "steps": .integer(2), "ask": .object(ask)])))
        #expect(task.ask == HandedTask.Ask(id: "c1", question: question) && task.steps == 2)
        #expect(HandedTask(.object(["id": .string("t1"), "title": .string("周报"), "state": .string("没见过")])) == nil)
    }

    @Test("结果没说清有没有外来内容，按有算")
    func tainted() throws {
        let report = try #require(HandedTask.Report(.object(["title": .string("周报"), "isDone": .bool(true), "text": .string("好了"), "steps": .array([.object(["label": .string("找文件"), "isError": .bool(true)])])])))
        #expect(report.isTainted && report.steps == ["✗ 找文件"])
    }

    @Test("看文件：只在后台有，要问，要写完整路径")
    func readFile() throws {
        #expect(!ToolCatalog.names.contains("read_file") && ToolCatalog.taskDefinitions.contains { $0.name == "read_file" })
        #expect(try ToolCall(name: "read_file", arguments: ["path": "/a/../b/方案.docx"]).question?.detail == "/b/方案.docx")
        #expect(throws: ToolError.self) { try ToolCall(name: "read_file", arguments: ["path": "方案.docx"]) }
        // 替身：卡片上写它真正指向的那个
        let folder = FileManager.default.temporaryDirectory.appending(path: "linzhuo-link-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let (real, link) = (folder.appending(path: "钥匙.txt"), folder.appending(path: "纪要.txt"))
        try Data("内容".utf8).write(to: real)
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: real)
        #expect(try ToolCall(name: "read_file", arguments: ["path": link.path]) == .readFile(path: real.path))
    }

    @Test("系统代理换成核心认的写法；没开就什么都不给")
    func proxy() {
        #expect(SystemProxy.environment(["HTTPSEnable": 0, "HTTPSProxy": "127.0.0.1", "HTTPSPort": 7890]).isEmpty)
        let on = SystemProxy.environment(["HTTPSEnable": 1, "HTTPSProxy": "127.0.0.1", "HTTPSPort": 7890, "ExceptionsList": ["*.local"]])
        #expect(on == ["HTTPS_PROXY": "http://127.0.0.1:7890", "NO_PROXY": "localhost,127.0.0.1,::1,*.local"])
    }

    @Test("每天几件：没写用默认的，乱写的收回到正常范围")
    func daily() throws {
        #expect(try JSONDecoder().decode(PetConfig.self, from: Data("{}".utf8)).tasksPerDay == 10)
        #expect(try JSONDecoder().decode(PetConfig.self, from: Data(#"{"tasksPerDay":-5,"tasks":false}"#.utf8)).tasksPerDay == 1)
    }

    @Test("点头点得晚，提醒的时间不跟着往后推；已经过了的不定")
    func lateAnswer() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "Asia/Shanghai"))
        let asked = Date(timeIntervalSince1970: 1_798_711_200) // 2026-12-31 18:00
        let todo = ToolCall.addTodo(title: "带竞品价格", minutesFromNow: 90)
        #expect(todo.reminderQuestion(askedAt: asked, calendar: calendar) == ToolQuestion(title: "加一条待办", detail: "19:30 提醒：带竞品价格"))
        #expect(ToolCall.setTimer(minutes: 60 * 24, text: "喝水").reminderQuestion(askedAt: asked, calendar: calendar)?.detail == "1 月 1 日 18:00 提醒：喝水")
        #expect(try todo.answered(at: asked.addingTimeInterval(3600), askedAt: asked) == .addTodo(title: "带竞品价格", minutesFromNow: 30))
        #expect(throws: ToolError.self) { try todo.answered(at: asked.addingTimeInterval(5400), askedAt: asked) }
        let plain = ToolCall.addTodo(title: "买票", minutesFromNow: nil)
        #expect(try plain.answered(at: asked.addingTimeInterval(9e6), askedAt: asked) == plain && plain.reminderQuestion(askedAt: asked) == nil)
    }
}
