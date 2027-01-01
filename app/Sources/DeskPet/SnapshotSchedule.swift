import AppKit
import PetCore
import SwiftUI

/// 「定时」一页，和聊天里、气泡里相关的几样。
extension Snapshot {
    private static let place = SchedulePlace(label: "杭州（浙江，中国）", latitude: 30.29, longitude: 120.16)
    private static let morning = ScheduleForm(kind: .task, title: "早报", brief: "看今天的日程和天气，再看昨天编程助手跑完了什么，挑要紧的说三句。", when: ScheduleWhen(.weekly, days: [1, 2, 3, 4, 5], time: "09:00"), uses: ["read_calendar", "get_weather", "work_log", "add_note"], place: place, mode: .ask)

    /// 样例的样子和核心给的一样，走同一条路读进来
    private static func page(asksFirst: Bool, isEmpty: Bool = false) throws -> SchedulePage {
        func item(_ id: String, _ form: ScheduleForm, _ timing: String, _ status: String, isOn: Bool = true, isOver: Bool = false, owner: String? = nil, history: [(String, Bool, String)] = []) throws -> JSONValue {
            var fields = try JSONValue(encoding: form).fields ?? [:]
            let past = history.map { JSONValue.object(["day": .string($0.0), "isDone": .bool($0.1), "text": .string($0.2)]) }
            fields.merge(["id": .string(id), "timing": .string(timing), "status": .string(status), "isOn": .bool(isOn), "isOver": .bool(isOver), "owner": owner.map(JSONValue.string) ?? .null, "history": .array(past)]) { $1 }
            return .object(fields)
        }
        func choice(_ name: String, _ label: String, _ detail: String, isAsking: Bool = false, canSkip: Bool = false) -> JSONValue {
            .object(["name": .string(name), "label": .string(label), "detail": .string(detail), "isAsking": .bool(isAsking), "canSkip": .bool(canSkip), "isChange": .bool(false)])
        }
        let items = try isEmpty ? [] : [
            item("s1", morning, "周一到周五 09:00", "下次 1 月 4 日 周一", history: [("12 月 31 日 09:00", true, "办完了"), ("12 月 30 日 09:00", false, "那会儿电脑没开，当天也没打开"), ("12 月 29 日 09:00", true, "办完了")]),
            item("s2", ScheduleForm(kind: .task, title: "每周回顾", brief: "看这周跑完了什么", when: ScheduleWhen(.weekly, days: [5], time: "18:00"), uses: ["work_log"], mode: .go), "每周五 18:00", "下次 1 月 8 日 周五", owner: "小鲸"),
            item("s3", ScheduleForm(kind: .remind, title: "起来走走", brief: "三点啦，起来走走，喝口水", when: ScheduleWhen(.daily, time: "15:00"), mode: .ask), "每天 15:00", "下次 今天"),
            item("s4", ScheduleForm(kind: .remind, title: "交房租", brief: "该交房租了", when: ScheduleWhen(.monthly, date: 31, time: "10:00"), mode: .ask), "每月 31 日 10:00", "关着", isOn: false),
        ]
        let choices = [
            choice("read_calendar", "看日程", "系统「日历」里的日程，只看不改"), choice("get_weather", "查天气", "今天和后面几天的，数据来自 Open-Meteo"), choice("work_log", "看编程助手跑完了什么", "项目名和用时，不含内容"),
            choice("add_note", "写笔记", "写进系统「备忘录」", isAsking: true, canSkip: true), choice("board__add", "团队看板 · 加一张卡片", "", isAsking: true),
        ]
        let starters: [JSONValue] = try [("早报", "看日程、天气和昨天跑完的活", "周一到周五 09:00"), ("收工小结", "今天跑完了什么，明天先做哪件", "周一到周五 18:30"), ("每周回顾", "这周做了什么，写成一篇笔记", "每周五 18:00")].map { title, detail, timing in
            .object(["title": .string(title), "detail": .string(detail), "brief": .string(detail), "when": try JSONValue(encoding: morning.when), "uses": .array([]), "timing": .string(timing)])
        }
        return try JSONValue.object(["items": .array(items), "choices": .array(choices), "starters": .array(isEmpty ? starters : [starters[1]]), "asksFirst": .bool(asksFirst), "max": .integer(10)]).decoded(SchedulePage.self)
    }

    private static func dated(_ change: (inout ToolQuestion.Look) -> Void) -> ToolQuestion.Look {
        var look = ToolQuestion.Look()
        look.isClock = true
        change(&look)
        return look
    }

    static func scheduleSheet() throws -> NSView {
        let timing = ScheduleTiming(isRight: true, next: "下次 1 月 4 日 周一")
        let small = PlacesFound(places: ["福建省", "江西", "海南"].map { SchedulePlace(label: "昆山（\($0)，中国）", latitude: 1, longitude: 2) }, isSure: false)
        let scenes: [(Bool, Bool, (ScheduleDesk) -> Void)] = [
            (false, true, { _ in }), (true, false, { _ in }),
            (true, false, { $0.preview(.item("s1"), form: morning, timing: timing) }),
            (false, false, { desk in
                var form = morning
                (form.when, form.place, form.canNote, form.mode) = (ScheduleWhen(.monthly, date: 31, time: "09:00"), nil, true, .go)
                desk.preview(.item(nil), form: form, timing: timing, city: "昆山", found: small)
            }),
            (false, false, { $0.preview(.item(nil), form: ScheduleForm(kind: .remind, title: "起来走走", brief: "三点啦，起来走走，喝口水", when: ScheduleWhen(.once, day: "2026-12-30", time: "15:00"), mode: .ask), timing: ScheduleTiming(isRight: false, next: "这个时间已经过了")) }),
        ]
        let pages: [NSView] = try scenes.map { asksFirst, isEmpty, scene in
            let controller = makeController()
            controller.tasks.preview([], schedule: try page(asksFirst: asksFirst, isEmpty: isEmpty))
            let model = SettingsModel(controller: controller)
            scene(model.schedule)
            return framed(SettingsView(model: model, tab: .schedule))
        }
        let off = makeController()
        off.updateConfig { $0.tasks = false }
        let closed = framed(SettingsView(model: SettingsModel(controller: off), tab: .schedule))
        let rows = [("叫它", "早报", ""), ("什么时候", "周一到周五 09:00", "下次 1 月 4 日 周一"), ("会用到", "看日程；查天气：杭州（浙江，中国）；看编程助手跑完了什么；写笔记（每次先问）", "没列的到时候用不了"), ("到点以后", "先问你一声，你点一下再办", ""), ("办什么", morning.brief + "\n每一条都写清楚。\n写完再看一遍。\n最后说一句今天先做哪件。", "")]
        let settled = ToolQuestion(title: "定一件定时的事", detail: "", look: dated { look in
            look.rows = rows.map { .init(name: $0.0, text: $0.1, more: $0.2) }
            (look.yes, look.no) = ("好，定下", "不用")
        })
        let due = ToolQuestion(title: "现在办「早报」", detail: morning.brief, look: dated { ($0.from, $0.yes, $0.no) = ("到点了", "好，去吧", "今天算了") })
        let chats = [
            framed(AskCard(question: settled, name: "小克") { _, _ in }.frame(width: 350).padding(10)),
            chat([HandedTask(id: "s1", title: "早报", state: .waiting, steps: 0, activity: "到点了，等你点头，今天内都行", ask: .init(id: "c1", question: due, isAgain: false), say: "09:00 了，「早报」现在办吗？")]),
            speech("09:00 了，「早报」现在办吗？"),
        ]
        return grid(pages + [closed] + chats, columns: 3)
    }

    private static func chat(_ tasks: [HandedTask]) -> NSView {
        let controller = makeController()
        controller.preview(bubble: .chat, history: ChatHistory(messages: [ChatMessage(role: .user, text: "以后每个工作日早上九点给我一份早报"), ChatMessage(role: .pet, text: "⏰ 定好了：早报，周一到周五 09:00", isNote: true), ChatMessage(role: .pet, text: "定好啦，到点喊你。")]))
        controller.tasks.preview(tasks)
        return framed(BubbleRoot(mode: .chat, controller: controller))
    }

    private static func speech(_ text: String) -> NSView {
        let mode = BubbleMode.speech(.hinted(text, hostApp: nil, opensDiary: false, nod: .init(task: "s1", ask: "c1")))
        let controller = makeController()
        controller.preview(bubble: mode)
        return framed(BubbleRoot(mode: mode, controller: controller))
    }

    private static func framed(_ content: some View) -> NSView {
        let view = NSHostingView(rootView: content)
        view.appearance = NSAppearance(named: .aqua)
        return view
    }
}
