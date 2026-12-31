import AppKit
import PetCore
import SwiftUI

extension Snapshot {
    /// 交代的事：在办、排队、等点头、断在半路、没办成、换了角色先放着，外加设置里那一页
    static func taskSheet() -> NSView {
        // 先把语言换好，下面的样例才是那种语言
        let sample = makeController()
        let trace = ChatMessage.Trace(sent: "找到定价方案那份文件，总结成三点，写进备忘录", got: "✓ 正在找「定价方案」…\n✓ 看文件 定价方案.md\n✓ 写进备忘录：定价方案要点")
        let history = ChatHistory(messages: [
            ChatMessage(role: .user, text: "把下周的会理一理，写篇笔记"), ChatMessage(role: .pet, text: "好，我去理，写之前会问你一声。你先忙 🧡"),
            ChatMessage(role: .pet, text: "🗂 " + L("「{title}」有结果了，用了 {count} 步", ["title": "总结定价方案", "count": "3"]), isNote: true, trace: trace),
            ChatMessage(role: .pet, text: "备忘录记好了，标题是「定价方案要点」。竞品刚降到 25 元，上线前再看一眼。"),
        ])
        let running = HandedTask(id: "t1", title: "整理下周的会", state: .running, steps: 4, activity: L("正在用「{server}」…", ["server": "飞书日历"]))
        let queued = [HandedTask(id: "t2", title: "查一下上周的退款记录，按原因分一分再写成表", state: .queued), HandedTask(id: "t3", title: "写周报", state: .queued), HandedTask(id: "t4", title: "找发票", state: .queued)]
        func waiting(isAgain: Bool) -> HandedTask {
            let detail = "周一 10:00 产品评审（三号会议室）\n周二 14:00 和设计过一遍引导页\n周四 16:00 定价会，要带竞品价格\n周四和周五下午撞了两场，都写在最后。" + String(repeating: "\n再确认一下参会的人。", count: isAgain ? 6 : 0)
            return HandedTask(id: "t1", title: "整理下周的会", state: .waiting, steps: 5, ask: .init(id: "c1", question: ToolQuestion(title: L("写进备忘录：{title}", ["title": "下周的会"]), detail: detail), isAgain: isAgain))
        }
        let failed = HandedTask(id: "t5", title: "总结定价方案", state: .failed, steps: 1, problem: L("还没填这个接口的密钥，在设置里填一下"))
        let away = HandedTask(id: "t6", title: "比较三家报价", state: .away, steps: 2, activity: L("换回{name}再接着办", ["name": "小鲸"]))
        let chats: [NSView] = [[running, away], [running] + queued, [waiting(isAgain: false), queued[1]], [waiting(isAgain: true)], [failed]].map { tasks in
            let controller = makeController()
            controller.preview(bubble: .chat, history: history)
            controller.tasks.preview(tasks)
            let view = NSHostingView(rootView: BubbleRoot(mode: .chat, controller: controller))
            view.appearance = NSAppearance(named: .aqua)
            return view
        }
        sample.tasks.preview([])
        let model = SettingsModel(controller: sample)
        let habits = NSHostingView(rootView: SettingsView(model: model, tab: .habits))
        habits.appearance = NSAppearance(named: .aqua)
        return grid(chats + [habits], columns: 3)
    }
}
