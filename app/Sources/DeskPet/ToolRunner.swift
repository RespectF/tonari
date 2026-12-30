import AppKit
import PetCore

/// 真正动手的地方。提醒类由控制器自己管，不在这里。
@MainActor
protocol ToolRunning {
    func run(_ call: ToolCall) async throws -> String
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
        case .setTimer, .listTimers, .cancelTimer, .remember, .forget, .followUp, .dropFollowUp: throw ToolError("这个工具不在这里处理")
        }
    }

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

    private struct Output: Sendable {
        let status: Int32
        let output: String
        let errors: String
    }

    private static func launch(_ path: String, _ arguments: [String], timeout: Double) async throws -> Output {
        let process = Process()
        let (out, err) = (Pipe(), Pipe())
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = arguments
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = out
        process.standardError = err
        try process.run()
        let watchdog = Task {
            try await Task.sleep(for: .seconds(timeout))
            process.terminate()
        }
        defer { watchdog.cancel() }
        async let output = read(out)
        async let errors = read(err)
        let texts = await (output, errors)
        process.waitUntilExit()
        guard process.terminationReason == .exit else { throw ToolError("等太久了，没做完") }
        return Output(status: process.terminationStatus, output: texts.0, errors: String(texts.1.trimmingCharacters(in: .whitespacesAndNewlines).suffix(200)))
    }

    private nonisolated static func read(_ pipe: Pipe) async -> String {
        await withCheckedContinuation { continuation in
            DispatchQueue.global().async {
                continuation.resume(returning: String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self))
            }
        }
    }
}

/// 自检用（环境变量 DESKPET_DRY_TOOLS）：只报告会做什么，不真的动手。
struct DryToolRunner: ToolRunning {
    func run(_ call: ToolCall) async throws -> String {
        print("  〔演练〕\(call)")
        if case .findFiles = call { return "/Users/me/定价方案.md（改于 2026-12-30 05:17，UTC 时间）" }
        if case .listShortcuts = call { return "专注模式\n下班" }
        return "已完成"
    }
}
