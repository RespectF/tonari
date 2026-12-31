import Foundation

public struct ToolError: LocalizedError, Equatable, Sendable {
    public let message: String
    public init(_ message: String) { self.message = message }
    public var errorDescription: String? { message }
}

/// 确认卡片的内容，必须和实际执行的一字不差。
public struct ToolQuestion: Equatable, Sendable {
    private static var longDetail: Int { Language.current.roomy(120) }

    public let title: String
    public let detail: String
    /// 会发给谁；只在本机办的事没有
    public let to: String?
    /// 卡片上给不给「以后都行」
    public let canAlways: Bool

    public init(title: String, detail: String, to: String? = nil, canAlways: Bool = false) {
        self.title = title
        self.detail = detail
        self.to = to
        self.canAlways = canAlways
    }

    /// 一眼看不完时要告诉用户还有多少
    public var lengthNote: String? { detail.count > Self.longDetail ? L("共 {count} 字，往下滚动看完整内容", ["count": "\(detail.count)"]) : nil }
}

/// 桌宠自带的全部本事。没有列在这里的，除非你自己接了外面的工具，否则一律做不了：不能执行命令、改删文件、替人发消息、模拟点击。
public enum ToolCall: Equatable, Sendable {
    case openApp(name: String)
    case findFiles(name: String)
    case setTimer(minutes: Double, text: String)
    case listTimers
    case cancelTimer(id: Int)
    case remember(text: String)
    case forget(id: Int)
    case followUp(about: String, day: String, hour: Int)
    case dropFollowUp(id: Int)
    case setVolume(percent: Int)
    case listShortcuts
    // 以下会先弹卡片问用户
    case openWebsite(URL)
    case openFile(path: String)
    case addNote(title: String, content: String)
    case addTodo(title: String, minutesFromNow: Double?)
    case runShortcut(name: String)

    static let maxTextLength = 4000
    static let maxShortText = 100
    static let maxAddressLength = 300
    static let maxTimerMinutes: Double = 7 * 24 * 60

    /// 需要用户点头的操作返回要问的话；其余返回 nil。
    public var question: ToolQuestion? {
        switch self {
        case .openApp, .findFiles, .setTimer, .listTimers, .cancelTimer, .remember, .forget, .followUp, .dropFollowUp, .setVolume, .listShortcuts: nil
        case let .openWebsite(url): ToolQuestion(title: L("打开网页 {host}", ["host": url.host() ?? ""]), detail: url.absoluteString)
        case let .openFile(path): ToolQuestion(title: L("打开文件 {name}", ["name": (path as NSString).lastPathComponent]), detail: (path as NSString).abbreviatingWithTildeInPath)
        case let .addNote(title, content): ToolQuestion(title: L("写进备忘录：{title}", ["title": title]), detail: content)
        case let .addTodo(title, minutes): ToolQuestion(title: L("加一条待办"), detail: title + (minutes.map { "\n" + L("{time}后提醒", ["time": Self.spoken(minutes: $0)]) } ?? ""))
        case let .runShortcut(name): ToolQuestion(title: L("运行快捷指令"), detail: name)
        }
    }

    public var activity: String {
        switch self {
        case let .openApp(name): L("正在打开「{name}」…", ["name": name])
        case let .findFiles(name): L("正在找「{name}」…", ["name": name])
        case .setTimer, .listTimers, .cancelTimer: L("正在看提醒…")
        case .remember, .forget, .followUp, .dropFollowUp: L("正在翻小本子…")
        case .setVolume: L("正在调音量…")
        case .listShortcuts: L("正在看快捷指令…")
        case .openWebsite: L("正在打开网页…")
        case .openFile: L("正在打开文件…")
        case .addNote: L("正在写备忘录…")
        case .addTodo: L("正在加待办…")
        case let .runShortcut(name): L("正在运行「{name}」…", ["name": name])
        }
    }

    public static func spoken(minutes: Double) -> String {
        LocalDate.duration(seconds: minutes < 1 ? Int((minutes * 60).rounded()) : Int(minutes.rounded()) * 60)
    }
}

// MARK: 解析模型给的参数

extension ToolCall {
    public init(name: String, arguments: [String: Any]) throws {
        let input = Arguments(values: arguments)
        switch name {
        case "open_app": self = .openApp(name: try input.text("name"))
        case "find_files": self = .findFiles(name: try input.text("name"))
        case "set_timer":
            self = .setTimer(minutes: try input.number("minutes", in: 0.1...Self.maxTimerMinutes), text: try input.text("text", limit: Self.maxShortText))
        case "list_timers": self = .listTimers
        case "remember": self = .remember(text: try input.text("text", limit: MemoryBook.maxLength))
        case "forget": self = .forget(id: Int(try input.number("id", in: 1...100_000)))
        case "follow_up":
            self = .followUp(about: try input.line("about", limit: FollowUpBook.maxLength), day: try input.text("day", limit: 10), hour: Int(try input.number("hour", in: 0...23)))
        case "drop_follow_up": self = .dropFollowUp(id: Int(try input.number("id", in: 1...100_000)))
        case "cancel_timer": self = .cancelTimer(id: Int(try input.number("id", in: 1...1_000_000)))
        case "set_volume": self = .setVolume(percent: Int(try input.number("percent", in: 0...100)))
        case "list_shortcuts": self = .listShortcuts
        case "open_website": self = .openWebsite(try Self.webAddress(input.text("url", limit: Self.maxAddressLength)))
        case "open_file": self = .openFile(path: try input.text("path"))
        case "add_note": self = .addNote(title: try input.text("title", limit: Self.maxShortText), content: try input.text("content"))
        case "add_todo":
            let minutes = arguments["minutes_from_now"] == nil ? nil : try input.number("minutes_from_now", in: 0.1...(366 * 24 * 60))
            self = .addTodo(title: try input.text("title", limit: Self.maxShortText), minutesFromNow: minutes)
        case "run_shortcut": self = .runShortcut(name: try input.text("name"))
        default: throw ToolError("没有「\(name)」这个工具")
        }
    }

    /// 只放行普通网址，挡掉 file:、javascript: 和会唤起其他 App 的自定义协议。
    static func webAddress(_ text: String) throws -> URL {
        let full = text.contains("://") ? text : "https://\(text)"
        guard let url = URL(string: full), let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
              let host = url.host(), host.contains(".") || host == "localhost", url.user() == nil
        else { throw ToolError("网址不对，只能打开 http 或 https 开头的网页") }
        return url
    }

    private static let harmless: Set<Unicode.Scalar> = ["\n", "\t"]
    /// 显示成空白的韩文占位符
    private static let blankLetters: Set<Unicode.Scalar> = ["\u{115F}", "\u{1160}", "\u{3164}", "\u{FFA0}"]
    private static let hiddenKinds: Set<Unicode.GeneralCategory> = [.control, .format, .lineSeparator, .paragraphSeparator, .privateUse, .unassigned, .surrogate]

    /// 去掉看不见的字符，免得有人把话藏在里面，你看到的和实际内容不一样
    public static func visible(_ text: String) -> String {
        let shown = text.replacingOccurrences(of: "\r\n", with: "\n").unicodeScalars.filter { scalar in
            harmless.contains(scalar) || isJoiner(scalar) || !(hiddenKinds.contains(scalar.properties.generalCategory) || blankLetters.contains(scalar) || (0xE0100...0xE01EF).contains(scalar.value))
        }
        return String(String.UnicodeScalarView(shown.contains(where: isJoiner) ? withoutStrayJoiners(Array(shown)) : Array(shown)))
    }

    private static func isJoiner(_ scalar: Unicode.Scalar) -> Bool { scalar == "\u{200D}" || scalar == "\u{034F}" || (0xFE00...0xFE0F).contains(scalar.value) }

    /// 连接符只在真的拼表情时留着，别处用不上，出现就是在藏东西
    private static func withoutStrayJoiners(_ scalars: [Unicode.Scalar]) -> [Unicode.Scalar] {
        func isEmoji(_ index: Int) -> Bool { scalars.indices.contains(index) && !scalars[index].isASCII && scalars[index].properties.isEmoji }
        return scalars.indices.filter { index in
            switch scalars[index] {
            case "\u{FE0F}": isEmoji(index - 1) || (index + 1 < scalars.count && scalars[index + 1] == "\u{20E3}")
            case "\u{200D}": isEmoji(index + 1) && (isEmoji(index - 1) || (index > 0 && scalars[index - 1] == "\u{FE0F}" && isEmoji(index - 2)))
            default: !isJoiner(scalars[index])
            }
        }.map { scalars[$0] }
    }

    private struct Arguments {
        let values: [String: Any]

        func text(_ key: String, limit: Int = ToolCall.maxTextLength) throws -> String {
            let text = ToolCall.visible(values[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { throw ToolError("缺少参数 \(key)") }
            guard text.unicodeScalars.count <= limit else { throw ToolError("参数 \(key) 太长，最多 \(limit) 字") }
            return text
        }

        /// 只要一行，换行变成空格
        func line(_ key: String, limit: Int) throws -> String {
            try text(key, limit: limit).components(separatedBy: .newlines).filter { !$0.isEmpty }.joined(separator: " ")
        }

        func number(_ key: String, in range: ClosedRange<Double>) throws -> Double {
            guard let number = (values[key] as? NSNumber)?.doubleValue ?? (values[key] as? String).flatMap(Double.init)
            else { throw ToolError("缺少参数 \(key)") }
            guard range.contains(number) else { throw ToolError("参数 \(key) 要在 \(range.lowerBound) 到 \(range.upperBound) 之间") }
            return number
        }
    }
}
