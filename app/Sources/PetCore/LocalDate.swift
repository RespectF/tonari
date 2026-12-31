import Foundation

/// 日期和时长，按当前语言的习惯写。
public enum LocalDate {
    /// `12 月 30 日`，带星期是 `12 月 30 日 周三`；英语、日语照各自的习惯
    public static func day(_ date: Date, hasWeekday: Bool = false, hasYear: Bool = false, calendar: Calendar = .civil) -> String {
        let language = Language.current
        switch language {
        case .en, .ja: return foreign(date, language, "MMMd" + (hasWeekday ? "EEE" : "") + (hasYear ? "y" : ""), calendar)
        case .zhHans, .zhHant:
            let parts = calendar.dateComponents([.year, .month, .day, .weekday], from: date)
            let weekday = (language == .zhHans ? "周" : "週") + ["日", "一", "二", "三", "四", "五", "六"][((parts.weekday ?? 1) - 1) % 7]
            return (hasYear ? "\(parts.year ?? 0) 年 " : "") + "\(parts.month ?? 0) 月 \(parts.day ?? 0) 日" + (hasWeekday ? " \(weekday)" : "")
        }
    }

    private static func foreign(_ date: Date, _ language: Language, _ template: String, _ calendar: Calendar) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: language == .en ? "en_US" : "ja_JP")
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter.string(from: date)
    }

    /// 从周一到周日，小圆钮上写的
    public static var weekdayNames: [String] {
        switch Language.current {
        case .en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        case .ja: ["月", "火", "水", "木", "金", "土", "日"]
        case .zhHans, .zhHant: ["一", "二", "三", "四", "五", "六", "日"]
        }
    }

    /// `15:57`
    public static func time(_ date: Date, calendar: Calendar = .civil) -> String {
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }

    /// `45 秒`、`12 分钟`、`2 小时`、`1 小时 30 分`
    static func duration(seconds: Int) -> String {
        if seconds < 60 { return L("{count} 秒", ["count": "\(seconds)"]) }
        if seconds < 3600 { return L("{count} 分钟", ["count": "\(seconds / 60)"]) }
        let (hours, minutes) = (seconds / 3600, seconds % 3600 / 60)
        return minutes == 0 ? L("{count} 小时", ["count": "\(hours)"]) : L("{hours} 小时 {minutes} 分", ["hours": "\(hours)", "minutes": "\(minutes)"])
    }
}
