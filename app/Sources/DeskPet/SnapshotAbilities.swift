import AppKit
import PetCore
import SwiftUI

/// 「本事」一页和聊天里相关的几样。
extension Snapshot {
    private static func tool(_ name: String, _ title: String?, _ summary: String, isLook: Bool, isOn: Bool = true, mode: OutsideTool.Mode = .ask) -> OutsideTool {
        let raw: JSONValue = .object(["name": .string(name), "description": .string(summary), "annotations": .object(["readOnlyHint": .bool(isLook)])].merging(title.map { ["title": .string($0)] } ?? [:]) { $1 })
        var tool = OutsideTool(raw: raw)!
        (tool.isOn, tool.mode) = (isOn, mode)
        return tool
    }

    private static let map = OutsideServer(id: "amap", name: "高德地图", how: .web(URL(string: "https://mcp.amap.com/mcp")!), secrets: [ServerSecret(name: "key", place: .query)], tools: [
        tool("maps_weather", nil, "根据城市名称或者标准adcode查询指定城市的天气", isLook: true, mode: .always), tool("maps_direction_driving", "查驾车路线", "驾车路径规划，返回距离和预计用时", isLook: true),
        tool("maps_schema_navi", "打开导航", "在手机上打开导航，把你带到指定的地方。说明很长的时候最多显示两行，再长就用省略号收住，鼠标停上去能看全文，这样一页能多放几个工具", isLook: false), tool("maps_geo", nil, "", isLook: true, isOn: false),
    ])
    private static let servers = [
        map, OutsideServer(id: "board", name: "团队看板", how: .program("npx", ["-y", "@team/board-mcp", "--token", "{{--token}}"]), secrets: [ServerSecret(name: "--token", place: .arg)], tools: [tool("add", "加一张卡片", "", isLook: false)]),
        OutsideServer(id: "docs", name: "公司文档", how: .program("uvx", ["docs-mcp"]), secrets: [], isOn: false, tools: [tool("search", nil, "", isLook: true)]),
    ]

    private static func shelve(_ name: String, _ text: String, script: Bool = false) throws -> URL {
        let folder = paths.root.appending(path: "samples").appending(path: name)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try text.write(to: folder.appending(path: "SKILL.md"), atomically: true, encoding: .utf8)
        if script { try "print(1)".write(to: folder.appending(path: "run.py"), atomically: true, encoding: .utf8) }
        return folder
    }

    /// 接了三家、教了两样的她
    private static func seasoned(isActing: Bool = true) throws -> PetController {
        try paths.prepare()
        try JSONEncoder().encode(servers).write(to: paths.servers)
        try? FileManager.default.removeItem(at: paths.skillList)
        let controller = makeController { order in throw LinkError(order.how.isLocal ? .missing : .slow) }
        let shelf = controller.abilities.shelf
        try shelf.teach(from: shelve("weekly-report", "---\nname: weekly-report\ndescription: 写周报。先问三件事：这周做完了什么、卡在哪、下周打算做什么，再写成三段\n---\n# 周报\n\n先问三件事：\n1. 这周做完了什么\n2. 卡在哪\n3. 下周打算做什么\n\n再写成三段，每段不超过三行，不写空话。"))
        try shelf.teach(from: shelve("行李单", "---\nname: 行李单\ndescription: 出门前按天数和天气列行李\n---\n按天数和天气列。", script: true))
        if !isActing { controller.updateConfig { $0.tools = false } }
        return controller
    }

    static func abilitySheet() throws -> NSView {
        let pasted = #"{ "mcpServers": { "高德地图": { "command": "npx", "args": ["-y", "@amap/amap-maps-mcp-server"], "env": { "AMAP_MAPS_API_KEY": "<your key>", "LANG": "zh" } }, "b": { "url": "https://b.com" } } }"#
        let found = [("frontend-design", "Create distinctive, production-grade frontend interfaces with high design quality.", "Claude Code", false), ("weekly-report", "", "Claude Code", false), ("pdf", "读写 PDF、合并拆分", "Codex", true)].map { SkillShelf.Found(name: $0.0, summary: $0.1, from: $0.2, folder: paths.root, hasScripts: $0.3) }
        let scenes: [(AbilityDesk) -> Void] = [
            { _ in }, { $0.preview(.adding) },
            { desk in desk.preview(.adding); desk.pasted = pasted },
            { desk in desk.preview(.adding); desk.pasted = "https://mcp.amap.com/mcp?key=abc"; desk.preview(.adding, isConnecting: true) },
            { desk in desk.preview(.adding); desk.pasted = "npx -y @team/board-mcp"; desk.preview(.adding, problem: L("没找到 {program}，它是 {maker} 带的，先装好 {maker} 再试", ["program": "npx", "maker": "Node.js"])) },
            { $0.preview(.server("amap"), tools: map.tools) },
            { desk in desk.preview(.shelf, found: found); desk.wanted = ["pdf"] },
            { $0.preview(.skill("行李单")) },
        ]
        let views = try scenes.enumerated().map { index, scene in
            let controller = try seasoned()
            if index == 0 {
                controller.abilities.outside.retry("board")
                SelfCheck.wait(0.2)
            }
            let model = SettingsModel(controller: controller)
            scene(model.abilities)
            return settings(model)
        }
        return try grid(views + [settings(SettingsModel(controller: blank()))], columns: 3)
    }

    private static func blank() throws -> PetController {
        for file in [paths.servers, paths.skillList] { try? FileManager.default.removeItem(at: file) }
        let controller = makeController()
        controller.updateConfig { $0.tools = false }
        return controller
    }

    private static func settings(_ model: SettingsModel) -> NSView {
        let view = NSHostingView(rootView: SettingsView(model: model, tab: .abilities))
        view.appearance = NSAppearance(named: .aqua)
        return view
    }

    static func abilityChatSheet() throws -> NSView {
        let trace = ChatMessage.Trace(sent: "city：杭州", got: "杭州，小雨，12 到 17 度，东风 3 级。\n明天多云，13 到 19 度。")
        let history = ChatHistory(messages: [
            ChatMessage(role: .user, text: "明天去杭州要带伞吗"), ChatMessage(role: .pet, text: "用了「高德地图」的「maps_weather」", isNote: true, trace: trace), ChatMessage(role: .pet, text: "今天小雨，明天转多云。带把折叠的吧，占不了多少地方。"),
            ChatMessage(role: .pet, text: "翻了「行李单」", isNote: true, trace: trace),
        ])
        let look = ToolQuestion(title: L("用「{server}」的「{tool}」", ["server": "高德地图", "tool": "查驾车路线"]), detail: "origin：120.15,30.28\ndestination：120.43,30.23\ntype：避开高速，少走收费路", to: L("会发给：{place}", ["place": "mcp.amap.com"]) + "（maps_direction_driving）", canAlways: true)
        let change = ToolQuestion(title: L("用「{server}」的「{tool}」", ["server": "团队看板", "tool": "加一张卡片"]), detail: "title：定价会结论\nowner：阿远", to: L("会交给：你电脑上的 {program}", ["program": "npx"]) + "（add）")
        let scenes: [(PetController) -> Void] = [
            { $0.preview(bubble: .chat, history: history) }, { $0.preview(bubble: .chat, history: history, ask: ToolAsk(id: UUID(), question: look)) }, { $0.preview(bubble: .chat, history: history, ask: ToolAsk(id: UUID(), question: change)) },
            { $0.preview(bubble: .chat, history: history, activity: L("正在用「{server}」…", ["server": "高德地图"])) },
            { controller in controller.preview(bubble: .chat, history: history); controller.typed = "/" },
        ]
        let views: [NSView] = try scenes.map { scene in
            let controller = try seasoned()
            scene(controller)
            return NSHostingView(rootView: BubbleRoot(mode: controller.bubble, controller: controller))
        }
        let empty = try blank()
        empty.updateConfig { $0.tools = true }
        empty.preview(bubble: .chat, history: history)
        empty.typed = "/"
        let opened = NSHostingView(rootView: TraceRow(text: "用了「高德地图」的「maps_weather」", trace: trace, isOpen: true).frame(width: 330).padding().background { Paper() })
        return grid(views + [NSHostingView(rootView: BubbleRoot(mode: .chat, controller: empty)), opened], columns: 4)
    }
}
