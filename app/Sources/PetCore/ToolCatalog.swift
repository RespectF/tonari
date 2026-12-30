import Foundation

/// 告诉模型有哪些工具、参数怎么填。
public enum ToolCatalog {
    private struct Entry {
        let name: String
        let summary: String
        var texts: [String: String] = [:]
        var numbers: [String: String] = [:]
        var optional: Set<String> = []
    }

    private static let entries = [
        Entry(name: "open_app", summary: "打开或切换到本机的一个 App", texts: ["name": "App 名字，中英文都行，例如 备忘录"]),
        Entry(name: "find_files", summary: "按文件名在对方的个人文件夹里找文件，返回路径和修改时间，不读内容", texts: ["name": "文件名里的关键词"]),
        Entry(name: "open_file", summary: "打开 find_files 找到的一个文件，会先问对方", texts: ["path": "find_files 返回的完整路径"]),
        Entry(name: "open_website", summary: "在默认浏览器打开网页，会先问对方", texts: ["url": "完整网址"]),
        Entry(name: "set_timer", summary: "过一会儿由你弹气泡提醒对方，适合喝水、关火、开会这类短提醒", texts: ["text": "到点时你要说的话，用你自己的口吻"], numbers: ["minutes": "多少分钟后"]),
        Entry(name: "list_timers", summary: "看还有哪些没到点的提醒"),
        Entry(name: "cancel_timer", summary: "取消一个提醒", numbers: ["id": "list_timers 里的编号"]),
        Entry(name: "remember", summary: "把关于对方、以后还用得上的一件事记进长期记忆，对方让你记住时用；不记密码、证件号这类东西", texts: ["text": "一句话，主语用“对方”，日期写具体年月日"]),
        Entry(name: "forget", summary: "对方让你忘掉时，删掉一条长期记忆", numbers: ["id": "记忆前面的编号"]),
        Entry(name: "follow_up", summary: "对方随口提到以后几天有件大事时记下，到时候由你主动问一句结果。不是闹钟，对方要你准点提醒就用 set_timer 或 add_todo", texts: ["about": "一句话说清是什么事，不超过 40 字", "day": "哪天问，写成 2027-01-08 这样，一般是事情结束的当天或第二天"], numbers: ["hour": "几点以后问，9 到 21，挑事情结束后的钟点"]),
        Entry(name: "drop_follow_up", summary: "对方说不用问了，就从惦记清单里去掉一件", numbers: ["id": "清单前面的编号"]),
        Entry(name: "add_note", summary: "在系统「备忘录」里新建一条，会先问对方", texts: ["title": "标题", "content": "正文，纯文本"]),
        Entry(name: "add_todo", summary: "在系统「提醒事项」里加一条待办，会先问对方", texts: ["title": "待办内容"], numbers: ["minutes_from_now": "多少分钟后提醒，不需要就不填"], optional: ["minutes_from_now"]),
        Entry(name: "set_volume", summary: "调系统音量", numbers: ["percent": "0 到 100，0 是静音"]),
        Entry(name: "list_shortcuts", summary: "列出对方在「快捷指令」App 里做好的指令"),
        Entry(name: "run_shortcut", summary: "运行其中一个快捷指令，会先问对方", texts: ["name": "list_shortcuts 里的完整名字"]),
    ]

    public static var names: [String] { entries.map(\.name) }

    public static var definitions: [[String: Any]] {
        entries.map { entry in
            let properties = entry.texts.mapValues { ["type": "string", "description": $0] }
                .merging(entry.numbers.mapValues { ["type": "number", "description": $0] }) { first, _ in first }
            return [
                "name": entry.name,
                "description": entry.summary,
                "inputSchema": ["type": "object", "properties": properties, "required": properties.keys.filter { !entry.optional.contains($0) }.sorted()],
            ]
        }
    }

    /// OpenAI 兼容接口用的写法，内容和 `definitions` 相同。
    public static var functions: [[String: Any]] {
        definitions.map { ["type": "function", "function": ["name": $0["name"] ?? "", "description": $0["description"] ?? "", "parameters": $0["inputSchema"] ?? [:]]] }
    }
}
