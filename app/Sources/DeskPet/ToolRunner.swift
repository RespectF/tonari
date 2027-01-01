import AppKit
import PetCore

/// 真正动手的地方。提醒类由控制器自己管，不在这里。
@MainActor
protocol ToolRunning {
    func run(_ call: ToolCall) async throws -> String
    /// 看日历要系统授权。你在跟前的时候先问好，免得她到点去看时才弹窗
    func askCalendar() async
    /// 系统问过你没有
    var hasAskedCalendar: Bool { get }
}

extension ToolRunning {
    func askCalendar() async {}
    var hasAskedCalendar: Bool { true }
}

@MainActor
final class ToolRunner: ToolRunning {
    /// 只允许打开自己刚找到过的文件，模型不能凭空给路径
    private var foundPaths: Set<String> = []

    func run(_ call: ToolCall) async throws -> String {
        switch call {
        case let .openApp(name): return try await openApp(name)
        case let .openWebsite(url):
            guard NSWorkspace.shared.open(url) else { throw ToolError("浏览器没打开") }
            return "已在浏览器打开"
        case let .findFiles(name): return try await findFiles(name)
        case let .openFile(path): return try openFile(path)
        case let .readFile(path): return try await Self.readFile(path)
        case let .setVolume(percent):
            _ = try await Self.script("on run argv\nset volume output volume (item 1 of argv as integer)\nend run", ["\(percent)"], app: "系统音量")
            return "音量已调到 \(percent)"
        case let .addNote(title, content):
            let html = "<h1>\(Self.escaped(title))</h1><div>\(Self.escaped(content).replacingOccurrences(of: "\n", with: "<br>"))</div>"
            _ = try await Self.script("on run argv\ntell application \"Notes\" to make new note with properties {body:item 1 of argv}\nend run", [html], app: "备忘录")
            return "已写进备忘录"
        case let .addTodo(title, minutes): return try await addTodo(title, minutes)
        case .listShortcuts:
            let names = try await shortcutNames()
            return names.isEmpty ? "对方还没有做任何快捷指令" : names.joined(separator: "\n")
        case let .runShortcut(name):
            guard try await shortcutNames().contains(name) else { throw ToolError("没有叫「\(name)」的快捷指令") }
            let result = try await Self.launch("/usr/bin/shortcuts", ["run", name], timeout: 60)
            guard result.status == 0 else { throw ToolError("快捷指令没跑成：\(result.errors)") }
            return "已运行「\(name)」"
        case let .readCalendar(day, days):
            let now = Date()
            return OutsideResult.framed(try await CalendarReader.read(from: day ?? now, days: days, now: now), from: L("日历"))
        case .setTimer, .listTimers, .cancelTimer, .remember, .forget, .followUp, .dropFollowUp: throw ToolError("这个工具不在这里处理")
        }
    }

    func askCalendar() async { await CalendarReader.askAccess() }
    var hasAskedCalendar: Bool { CalendarReader.isSettled }

    // MARK: App

    private func openApp(_ name: String) async throws -> String {
        let list = try await Self.launch("/usr/bin/mdfind", AppMatcher.searchArguments, timeout: 15).output
        let path = try AppMatcher.pick(name, from: AppMatcher.parse(list, home: NSHomeDirectory()))
        let options = NSWorkspace.OpenConfiguration()
        _ = try await NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: path), configuration: options)
        return "已打开「\(name)」"
    }

    // MARK: 文件

    private func findFiles(_ name: String) async throws -> String {
        let home = NSHomeDirectory()
        let result = try await Self.launch("/usr/bin/mdfind", FileFinder.arguments(name: name, home: home), timeout: 15)
        let files = FileFinder.parse(result.output, home: home)
        guard !files.isEmpty else { return "没找到文件名里带「\(name)」的文件" }
        foundPaths.formUnion(files.map(\.path))
        return files.map { "\($0.path)（改于 \($0.modified)，UTC 时间）" }.joined(separator: "\n")
    }

    private func openFile(_ path: String) throws -> String {
        guard foundPaths.contains(path) else { throw ToolError("只能打开刚才找到的文件，先用 find_files 找一下") }
        // 按真实文件判断类型，防止用替身伪装扩展名
        let url = URL(fileURLWithPath: path).resolvingSymlinksInPath()
        guard FileFinder.canOpen(url.path) else {
            NSWorkspace.shared.activateFileViewerSelecting([url])
            return "这种文件不适合直接打开，已在访达里显示出来"
        }
        guard NSWorkspace.shared.open(url) else { throw ToolError("文件没打开") }
        return "已打开"
    }

    /// 你在卡片上点过头的那一个。一看就是放密钥的，`FileReader` 会拒绝
    private static func readFile(_ path: String) async throws -> String {
        let peek = try await Task.detached { try FileReader.read(.file(URL(fileURLWithPath: path))) }.value
        guard let text = peek.text else { throw ToolError("这是图片或扫描件，在后台看不了") }
        return OutsideResult.framed("\(text)\n（\(peek.note ?? "")）", from: peek.label)
    }

    // MARK: 系统自带 App

    private func addTodo(_ title: String, _ minutes: Double?) async throws -> String {
        let source = """
        on run argv
        tell application "Reminders"
        if (count of argv) is 2 then
        make new reminder with properties {name:item 1 of argv, remind me date:(current date) + (item 2 of argv as integer)}
        else
        make new reminder with properties {name:item 1 of argv}
        end if
        end tell
        end run
        """
        _ = try await Self.script(source, [title] + (minutes.map { ["\(Int($0 * 60))"] } ?? []), app: "提醒事项")
        return "已加进提醒事项"
    }

    private func shortcutNames() async throws -> [String] {
        try await Self.launch("/usr/bin/shortcuts", ["list"], timeout: 15).output.split(separator: "\n").map(String.init)
    }

    private static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }

    /// 内容一律作为参数传入，不拼进脚本，避免被当成代码执行。
    private static func script(_ source: String, _ arguments: [String], app: String) async throws -> String {
        let result = try await launch("/usr/bin/osascript", ["-e", source, "--"] + arguments, timeout: 60)
        guard result.status == 0 else {
            if result.errors.contains("-1743") {
                throw ToolError("系统没允许我操作「\(app)」，要在 系统设置 → 隐私与安全性 → 自动化 里打开")
            }
            throw ToolError("「\(app)」没成功：\(result.errors)")
        }
        return result.output
    }

    private static func launch(_ path: String, _ arguments: [String], timeout: Double) async throws -> Command.Output {
        do { return try await Command.run(path, arguments, timeout: timeout) } catch is Command.TimedOut { throw ToolError("等太久了，没做完") }
    }
}

/// 自检用（环境变量 DESKPET_DRY_TOOLS）：只报告会做什么，不真的动手。
struct DryToolRunner: ToolRunning {
    func run(_ call: ToolCall) async throws -> String {
        print("  〔演练〕\(call)")
        if case .findFiles = call { return "/Users/me/定价方案.md（改于 2026-12-30 05:17，UTC 时间）" }
        if case .listShortcuts = call { return "专注模式\n下班" }
        if case .readCalendar = call { return OutsideResult.framed("2027-01-04 周一（今天）：\n- 10:00～11:00 产品评审，在三号会议室\n- 14:00～15:00 周会\n- 15:30～16:00 和设计对稿", from: "日历") }
        if case .readFile = call { return OutsideResult.framed("定价方案（12 月 30 日）\n个人版每月 29 元，团队版每人每月 59 元，年付打八折。\n学生凭学信网认证半价。\n1 月 15 日上线，上线首周所有版本再减 10 元。\n风险：竞品刚降到 25 元，团队版的退款率还没有数据。", from: "定价方案.md") }
        return "已完成"
    }
}
