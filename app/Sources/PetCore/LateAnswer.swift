import Foundation

/// 在后台办事时，你可能过很久才点头。说“多少分钟后”的，时间从她提出来那一刻算起，不跟着你点头的时间往后推。
extension ToolCall {
    private var ahead: (minutes: Double, text: String)? {
        switch self {
        case let .setTimer(minutes, text): (minutes, text)
        case let .addTodo(title, minutes?): (minutes, title)
        default: nil
        }
    }

    /// 卡片上写几点几分，不写“多久以后”；和时间无关的返回 nil
    public func reminderQuestion(askedAt: Date, calendar: Calendar = .civil) -> ToolQuestion? {
        guard let ahead else { return nil }
        let due = askedAt.addingTimeInterval(ahead.minutes * 60)
        // 不是当天的带上日期
        let time = (calendar.isDate(due, inSameDayAs: askedAt) ? "" : LocalDate.day(due, calendar: calendar) + " ") + LocalDate.time(due, calendar: calendar)
        let title = if case .setTimer = self { L("定一个提醒") } else { L("加一条待办") }
        return ToolQuestion(title: title, detail: L("{time} 提醒：{text}", ["time": time, "text": ahead.text]))
    }

    /// 这会儿才点头，还剩多少分钟
    public func answered(at now: Date, askedAt: Date) throws -> ToolCall {
        guard let ahead else { return self }
        let left = ahead.minutes - now.timeIntervalSince(askedAt) / 60
        guard left > 0 else { throw ToolError("定的时间已经过了，这个提醒没定成") }
        if case .setTimer = self { return .setTimer(minutes: left, text: ahead.text) }
        return .addTodo(title: ahead.text, minutesFromNow: left)
    }
}
