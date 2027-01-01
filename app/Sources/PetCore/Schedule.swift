import Foundation

/// 什么时候办：每天、每周某几天、每月某一天，或者只一次。算哪天到点在共用核心里。
public struct ScheduleWhen: Codable, Equatable, Sendable {
    public enum Pace: String, Codable, CaseIterable, Sendable { case daily, weekly, monthly, once }

    public var pace: Pace
    /// 1 是周一，7 是周日
    public var days: [Int]?
    public var date: Int?
    /// `2027-01-08`
    public var day: String?
    /// `09:00`
    public var time: String

    private enum CodingKeys: String, CodingKey { case pace = "repeat", days, date, day, time }

    public init(_ pace: Pace, days: [Int]? = nil, date: Int? = nil, day: String? = nil, time: String) { (self.pace, self.days, self.date, self.day, self.time) = (pace, days, date, day, time) }

    /// 换一种重复方式，先填上常用的
    public func turned(to next: Pace, now: Date, calendar: Calendar = .civil) -> ScheduleWhen {
        switch next {
        case .daily: ScheduleWhen(.daily, time: time)
        case .weekly: ScheduleWhen(.weekly, days: days ?? [1, 2, 3, 4, 5], time: time)
        case .monthly: ScheduleWhen(.monthly, date: date ?? 1, time: time)
        case .once: ScheduleWhen(.once, day: day ?? Self.key(of: calendar.date(byAdding: .day, value: 1, to: now) ?? now, calendar: calendar), time: time)
        }
    }

    public static func key(of date: Date, calendar: Calendar = .civil) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// 日期和钟点的选择框要的；没写对的用今天零点
    public func moment(now: Date, calendar: Calendar = .civil) -> Date {
        let clock = time.split(separator: ":").compactMap { Int($0) }
        let parts = (day ?? "").split(separator: "-").compactMap { Int($0) }
        let base = parts.count == 3 ? calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) ?? now : now
        return calendar.date(bySettingHour: clock.first ?? 0, minute: clock.count > 1 ? clock[1] : 0, second: 0, of: base) ?? base
    }
}

/// 查天气的城市，已经认准了是哪个省的
public struct SchedulePlace: Codable, Equatable, Hashable, Sendable {
    public let label: String
    public let latitude: Double
    public let longitude: Double

    public init(label: String, latitude: Double, longitude: Double) { (self.label, self.latitude, self.longitude) = (label, latitude, longitude) }
}

/// 填的那张表
public struct ScheduleForm: Codable, Equatable, Sendable {
    public enum Kind: String, Codable, Sendable { case task, remind }
    /// 到点先问一声，还是直接去办
    public enum Mode: String, Codable, Sendable { case ask, go }

    public var kind: Kind
    public var title = ""
    public var brief = ""
    public var when: ScheduleWhen
    /// 到时候能用哪几样工具
    public var uses: [String] = []
    /// 写笔记不用再问
    public var canNote = false
    public var place: SchedulePlace?
    public var mode: Mode

    public init(kind: Kind, title: String = "", brief: String = "", when: ScheduleWhen, uses: [String] = [], canNote: Bool = false, place: SchedulePlace? = nil, mode: Mode) {
        (self.kind, self.title, self.brief, self.when, self.uses, self.canNote, self.place, self.mode) = (kind, title, brief, when, uses, canNote, place, mode)
    }

    public var isBlank: Bool { [title, brief].contains { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }
}

/// 到时候能给她用的一样工具
public struct ScheduleChoice: Codable, Equatable, Identifiable, Sendable {
    public let name: String
    public let label: String
    public let detail: String
    /// 每次先弹卡片问你
    public let isAsking: Bool
    /// 可以设成不用再问
    public let canSkip: Bool
    /// 会改东西
    public let isChange: Bool
    public var id: String { name }

    public init(name: String, label: String, detail: String = "", isAsking: Bool = false, canSkip: Bool = false, isChange: Bool = false) { (self.name, self.label, self.detail, self.isAsking, self.canSkip, self.isChange) = (name, label, detail, isAsking, canSkip, isChange) }

    /// 告诉核心的，桌宠这边多出来的工具
    public var json: JSONValue { .object(["name": .string(name), "label": .string(label), "detail": .string(detail), "isAsking": .bool(isAsking), "isChange": .bool(isChange)]) }
}

/// 「定时」那一页，核心整个算好给过来
public struct SchedulePage: Codable, Equatable, Sendable {
    public struct Item: Codable, Equatable, Identifiable, Sendable {
        public struct Past: Codable, Equatable, Sendable {
            public let day: String
            public let isDone: Bool
            public let text: String
        }

        public let id: String
        public let kind: ScheduleForm.Kind
        public let title: String
        public let brief: String
        public let when: ScheduleWhen
        public let uses: [String]
        public let canNote: Bool
        public let place: SchedulePlace?
        public let mode: ScheduleForm.Mode
        public let isOn: Bool
        public let isOver: Bool
        /// `周一到周五 09:00`
        public let timing: String
        /// `下次 1 月 4 日 周一`，或者上次为什么没办
        public let status: String
        /// 原来归哪个别的角色
        public let owner: String?
        public let history: [Past]

        public var form: ScheduleForm { ScheduleForm(kind: kind, title: title, brief: brief, when: when, uses: uses, canNote: canNote, place: place, mode: mode) }
    }

    public struct Starter: Codable, Equatable, Identifiable, Sendable {
        public let title: String
        public let detail: String
        public let brief: String
        public let when: ScheduleWhen
        public let uses: [String]
        public let timing: String
        public var id: String { title }
    }

    public let items: [Item]
    public let choices: [ScheduleChoice]
    public let starters: [Starter]
    /// 用的模型到点要先问一声
    public let asksFirst: Bool

    public var defaultMode: ScheduleForm.Mode { asksFirst ? .ask : .go }
}

/// 边改边看的：下次是哪天，或者哪里不对
public struct ScheduleTiming: Codable, Equatable, Sendable {
    public let isRight: Bool
    public let next: String

    public init(isRight: Bool, next: String) { (self.isRight, self.next) = (isRight, next) }
}

/// 同名的城市
public struct PlacesFound: Codable, Equatable, Sendable {
    public let places: [SchedulePlace]
    /// 里面有大城市；全是小地方的多半不是要找的
    public let isSure: Bool

    public init(places: [SchedulePlace], isSure: Bool) { (self.places, self.isSure) = (places, isSure) }
}

extension JSONValue {
    public func decoded<Value: Decodable>(_ kind: Value.Type) throws -> Value { try JSONDecoder().decode(kind, from: JSONEncoder().encode(self)) }
    public init(encoding value: some Encodable) throws { self = try JSONValue(parsing: JSONEncoder().encode(value)) }
}
