import Foundation

/// 系统「日历」里的一件事。只带标题、时间、地点，备注和参加的人不要。
public struct AgendaEvent: Equatable, Sendable {
    let title: String
    let place: String
    let start: Date
    let end: Date
    let isAllDay: Bool

    public init(title: String, place: String = "", start: Date, end: Date, isAllDay: Bool = false) { (self.title, self.place, self.start, self.end, self.isAllDay) = (title, place, start, end, isAllDay) }
}

/// 把日程理成给模型看的几行
public enum Agenda {
    public static let maxDays = 14
    private static let (maxEvents, maxTitle) = (80, 80)

    /// 从哪天零点到哪天零点
    public static func range(from day: Date, days: Int, calendar: Calendar = .civil) -> DateInterval {
        let start = calendar.startOfDay(for: day)
        return DateInterval(start: start, end: calendar.date(byAdding: .day, value: days, to: start) ?? start.addingTimeInterval(86400 * Double(days)))
    }

    /// 跨天的每天都列一遍；看不见的字去掉，免得有人把话藏在邀请里
    public static func describe(_ events: [AgendaEvent], in range: DateInterval, now: Date, calendar: Calendar = .civil) -> String {
        let shown = events.sorted { ($0.isAllDay ? 0 : 1, $0.start) < ($1.isAllDay ? 0 : 1, $1.start) }.prefix(maxEvents)
        var (lines, day) = ([String](), range.start)
        while day < range.end {
            let next = calendar.date(byAdding: .day, value: 1, to: day) ?? range.end
            let mine = shown.filter { $0.start < next && $0.end > day }
            let name = ScheduleWhen.key(of: day, calendar: calendar) + " 周" + ["日", "一", "二", "三", "四", "五", "六"][calendar.component(.weekday, from: day) - 1] + (calendar.isDate(day, inSameDayAs: now) ? "（今天）" : "")
            lines.append(name + (mine.isEmpty ? "：没有日程" : "：\n" + mine.map { line($0, day: day, next: next, calendar: calendar) }.joined(separator: "\n")))
            day = next
        }
        if events.count > maxEvents { lines.append("（一共 \(events.count) 件，太多了，后面的没列）") }
        return lines.joined(separator: "\n")
    }

    private static func line(_ event: AgendaEvent, day: Date, next: Date, calendar: Calendar) -> String {
        func clock(_ date: Date) -> String { LocalDate.time(date, calendar: calendar) }
        let time = event.isAllDay || (event.start <= day && event.end >= next) ? "全天" : (event.start < day ? "前一天起" : clock(event.start)) + "～" + (event.end > next ? "次日" : clock(event.end))
        return "- \(time) \(tidy(event.title, or: "（没写标题）"))" + (event.place.isEmpty ? "" : "，在\(tidy(event.place, or: ""))")
    }

    private static func tidy(_ text: String, or blank: String) -> String {
        let plain = ToolCall.visible(text).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return plain.isEmpty ? blank : plain.count > maxTitle ? plain.prefix(maxTitle) + "…" : plain
    }
}
