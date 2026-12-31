import Foundation

extension Calendar {
    /// 公历，按本机时区。系统日历设成别的历法时，节日、季节和日期照样算得对。
    public static var civil: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }
}

/// 她会过的节。台词在 `PetLines` 里，键是 `fest.` 加这里的名字。
public enum Festival: String, CaseIterable, Sendable {
    case newYear, newYearsEve, springFestival, lantern, qingming, labor, dragonBoat, qixi, midAutumn, nationalDay, christmas

    /// 放什么特效：烟花，以及往下飘、往上升的小东西
    public struct Show: Equatable, Sendable {
        public var fireworks = false
        public var falling: [String] = []
        public var rising: [String] = []
        /// 每秒飘几个
        public var density: Double = 5
    }

    public var name: String {
        switch self {
        case .newYear: L("元旦")
        case .newYearsEve: L("除夕")
        case .springFestival: L("春节")
        case .lantern: L("元宵节")
        case .qingming: L("清明")
        case .labor: L("劳动节")
        case .dragonBoat: L("端午节")
        case .qixi: L("七夕")
        case .midAutumn: L("中秋节")
        case .nationalDay: L("国庆节")
        case .christmas: L("圣诞节")
        }
    }

    public var show: Show {
        switch self {
        case .newYear, .nationalDay: Show(fireworks: true)
        case .newYearsEve: Show(fireworks: true, rising: ["🏮"], density: 2)
        case .springFestival: Show(fireworks: true, falling: ["🧧", "🏮"], density: 3)
        case .lantern: Show(rising: ["🏮"], density: 4)
        case .qingming: Show(falling: ["🍃"], density: 1.5)
        case .labor: Show(falling: ["🌼", "🌿", "🌷"])
        case .dragonBoat: Show(falling: ["🍃", "🐲", "🌿"], density: 4)
        case .qixi: Show(falling: ["⭐️", "✨", "🎋"])
        case .midAutumn: Show(falling: ["🌼", "🥮", "🐇"], density: 4)
        case .christmas: Show(falling: ["❄️", "❄️", "🎄", "🔔"], density: 6)
        }
    }

    /// 清明是祭扫的日子，安安静静的，不欢呼
    public var isCheerful: Bool { self != .qingming }
    /// 零点那一刻就庆祝
    var startsAtMidnight: Bool { self == .newYear || self == .springFestival }

    /// 这一天是什么节；农历节日优先，例如中秋碰上国庆算中秋。
    public static func on(_ date: Date, timeZone: TimeZone = .current) -> Festival? {
        lunar(date, timeZone) ?? solar(date, timeZone)
    }

    /// `day` 形如 `2027-01-01`
    public static func on(day: String) -> Festival? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let noon = calendar(.gregorian, .current).date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12)) else { return nil }
        return on(noon)
    }

    private static func calendar(_ kind: Calendar.Identifier, _ zone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: kind)
        calendar.timeZone = zone
        return calendar
    }

    private static func solar(_ date: Date, _ zone: TimeZone) -> Festival? {
        let parts = calendar(.gregorian, zone).dateComponents([.year, .month, .day], from: date)
        switch (parts.month, parts.day) {
        case (1, 1): return .newYear
        case (5, 1): return .labor
        // 10 月 1 日只是简体中文用户那边的国庆
        case (10, 1): return Language.chosen == .zhHans ? .nationalDay : nil
        case (12, 25): return .christmas
        case let (4, day): return day == qingmingDay(in: parts.year ?? 2000) ? .qingming : nil
        default: return nil
        }
    }

    private static func lunar(_ date: Date, _ zone: TimeZone) -> Festival? {
        let chinese = calendar(.chinese, zone)
        func monthAndDay(_ date: Date) -> (month: Int, day: Int)? {
            let parts = chinese.dateComponents([.month, .day], from: date)
            guard parts.isLeapMonth != true, let month = parts.month, let day = parts.day else { return nil }
            return (month, day)
        }
        // 腊月有大小，除夕只能看明天是不是初一
        if let next = chinese.date(byAdding: .day, value: 1, to: date), let tomorrow = monthAndDay(next), tomorrow == (1, 1) { return .newYearsEve }
        guard let today = monthAndDay(date) else { return nil }
        switch today {
        case (1, 1): return .springFestival
        case (1, 15): return .lantern
        case (5, 5): return .dragonBoat
        case (7, 7): return .qixi
        case (8, 15): return .midAutumn
        default: return nil
        }
    }

    /// 节气近似公式，2000 到 2099 年适用
    private static func qingmingDay(in year: Int) -> Int {
        let short = year % 100
        return Int(Double(short) * 0.2422 + 4.81) - short / 4
    }
}

/// 什么时候送祝福：一个节只送一次；元旦和春节零点你还在，就在零点送。
public enum FestivalPolicy {
    static let hours = 8..<23
    static let midnightMinutes = 10

    /// 记在本机的“已经送过”标记
    public static func mark(_ festival: Festival, on date: Date, calendar: Calendar = .civil) -> String {
        "\(calendar.component(.year, from: date)).\(festival.rawValue)"
    }

    public static func due(at now: Date, greeted: String?, calendar: Calendar = .civil) -> Festival? {
        guard let festival = Festival.on(now, timeZone: calendar.timeZone), mark(festival, on: now, calendar: calendar) != greeted else { return nil }
        let parts = calendar.dateComponents([.hour, .minute], from: now)
        let (hour, minute) = (parts.hour ?? 0, parts.minute ?? 0)
        let isMidnight = festival.startsAtMidnight && hour == 0 && minute < midnightMinutes
        return isMidnight || hours.contains(hour) ? festival : nil
    }
}
