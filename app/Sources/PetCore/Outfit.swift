import Foundation

/// 她的衣服。图在角色文件夹的 `outfits/<名字>/` 里，没有这一套就穿平时那身。
public enum Outfit: String, CaseIterable, Sendable {
    case spring, summer, autumn, winter, night
    case newYear = "new-year", springFestival = "spring-festival", hanfu, christmas

    public var title: String {
        switch self {
        case .spring: L("春装")
        case .summer: L("夏装")
        case .autumn: L("秋装")
        case .winter: L("冬装")
        case .night: L("居家睡衣")
        case .newYear: L("跨年礼服")
        case .springFestival: L("新春装")
        case .hanfu: L("汉服")
        case .christmas: L("圣诞装")
        }
    }

    /// 这么晚、这么早，她都穿着睡衣
    static let nightHours = (from: 22, until: 8)

    /// 按节日、时间、季节挑：过节全天穿节日那套，其他日子夜里换睡衣，白天跟着季节走。
    public static func suited(to now: Date, calendar: Calendar = .civil) -> Outfit {
        if let festive = festive(on: now, calendar: calendar) { return festive }
        let hour = calendar.component(.hour, from: now)
        if hour >= nightHours.from || hour < nightHours.until { return .night }
        switch calendar.component(.month, from: now) {
        case 3...5: return .spring
        case 6...8: return .summer
        case 9...11: return .autumn
        default: return .winter
        }
    }

    private static func festive(on now: Date, calendar: Calendar) -> Outfit? {
        let parts = calendar.dateComponents([.month, .day], from: now)
        switch (parts.month, parts.day) {
        case (12, 24), (12, 25): return .christmas
        case (12, 31), (1, 1): return .newYear
        default: break
        }
        switch Festival.on(now, timeZone: calendar.timeZone) {
        case .newYearsEve, .springFestival, .lantern: return .springFestival
        case .dragonBoat, .qixi, .midAutumn: return .hanfu
        default: break
        }
        // 正月初二到初七还在过年
        let isNewYearWeek = (1...6).contains { back in
            calendar.date(byAdding: .day, value: -back, to: now).map { Festival.on($0, timeZone: calendar.timeZone) == .springFestival } ?? false
        }
        return isNewYearWeek ? .springFestival : nil
    }
}

/// 你在菜单里选的：自动换、一直穿平时那身，或者固定一套。
public enum OutfitChoice: Equatable, Sendable {
    case auto, usual, fixed(Outfit)

    public init(_ raw: String) {
        self = switch raw {
        case "usual": .usual
        default: Outfit(rawValue: raw).map { .fixed($0) } ?? .auto
        }
    }

    public var rawValue: String {
        switch self {
        case .auto: "auto"
        case .usual: "usual"
        case let .fixed(outfit): outfit.rawValue
        }
    }

    public func outfit(at now: Date, calendar: Calendar = .civil) -> Outfit? {
        switch self {
        case .auto: Outfit.suited(to: now, calendar: calendar)
        case .usual: nil
        case let .fixed(outfit): outfit
        }
    }
}
