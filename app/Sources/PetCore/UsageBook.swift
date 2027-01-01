import Foundation

/// 用自己的模型 API 花了多少 token。按「哪天、哪家、哪个模型」各记一行，只有数字，没有聊天内容。和 `windows/src/core/usage.js` 同一种存法
public struct UsageBook: Equatable, Sendable {
    /// 一次请求；`count` 是 nil 的，接口没说用了多少
    public struct Record: Equatable, Sendable {
        public let service: String
        public let model: String
        public let count: APIReply.Usage?

        public init(service: String, model: String, count: APIReply.Usage?) { (self.service, self.model, self.count) = (service, model, count) }

        /// 共用核心在后台办事时花的
        public init?(_ json: JSONValue) {
            guard let service = json["service"]?.text, let model = json["model"]?.text else { return nil }
            let count = json["input"]?.whole.map { APIReply.Usage(input: $0, output: json["output"]?.whole ?? 0, cached: json["cached"]?.whole ?? 0) }
            self.init(service: service, model: model, count: count)
        }
    }

    public struct Total: Codable, Equatable, Sendable {
        public var input = 0
        public var output = 0
        public var cached = 0
        public var calls = 0
        public var missed = 0

        public init() {}
        public var tokens: Int { input + output }

        static func + (one: Total, more: Total) -> Total {
            var sum = one
            sum.input += more.input
            sum.output += more.output
            sum.cached += more.cached
            sum.calls += more.calls
            sum.missed += more.missed
            return sum
        }
    }

    struct Row: Equatable, Sendable {
        let day: String
        let service: String
        let model: String
        let total: Total
    }

    public struct ModelTotal: Equatable, Sendable, Identifiable {
        public let service: String
        public let model: String
        public let total: Total
        public var id: String { "\(service) \(model)" }
    }

    /// 设置里显示的：今天、近 7 天、这个月，和这个月各个模型的，用得多的在前
    public struct Summary: Equatable, Sendable {
        public var today = Total()
        public var week = Total()
        public var month = Total()
        public var models: [ModelTotal] = []
        public init() {}
    }

    private static let keepDays = 400
    private(set) var rows: [Row]

    public init() { rows = [] }

    public static func load(from file: URL) throws -> UsageBook {
        guard FileManager.default.fileExists(atPath: file.path) else { return UsageBook() }
        return try JSONDecoder().decode(UsageBook.self, from: Data(contentsOf: file))
    }

    /// 读坏了改名留底，从头记，不然以后一笔也记不上
    public static func open(_ file: URL, at now: Date = Date()) throws -> UsageBook {
        do { return try load(from: file) } catch is DecodingError {
            try FileManager.default.moveItem(at: file, to: file.deletingPathExtension().appendingPathExtension("broken-\(Int(now.timeIntervalSince1970 * 1000)).json"))
            return UsageBook()
        }
    }

    public func save(to file: URL) throws { try JSONEncoder().encode(self).write(to: file, options: .atomic) }

    public func adding(_ record: Record, at now: Date, calendar: Calendar = .current) -> UsageBook {
        let day = Self.key(now, calendar: calendar)
        var fresh = Total()
        fresh.input = max(0, record.count?.input ?? 0)
        fresh.output = max(0, record.count?.output ?? 0)
        fresh.cached = min(fresh.input, max(0, record.count?.cached ?? 0))
        fresh.calls = 1
        fresh.missed = record.count == nil ? 1 : 0
        let isSame = { (row: Row) in row.day == day && row.service == record.service && row.model == record.model }
        let old = rows.first(where: isSame)?.total ?? Total()
        let oldest = Self.key(now, back: Self.keepDays, calendar: calendar)
        var next = UsageBook()
        next.rows = rows.filter { !isSame($0) && $0.day >= oldest } + [Row(day: day, service: record.service, model: record.model, total: old + fresh)]
        return next
    }

    public func summary(at now: Date, calendar: Calendar = .current) -> Summary {
        let today = Self.key(now, calendar: calendar)
        let weekStart = Self.key(now, back: 6, calendar: calendar)
        let past = rows.filter { $0.day <= today }
        let month = past.filter { $0.day.hasPrefix(today.prefix(7)) }
        let sum = { (rows: [Row]) in rows.reduce(Total()) { $0 + $1.total } }
        var summary = Summary()
        summary.today = sum(past.filter { $0.day == today })
        summary.week = sum(past.filter { $0.day >= weekStart })
        summary.month = sum(month)
        summary.models = Dictionary(grouping: month) { [$0.service, $0.model] }
            .map { ModelTotal(service: $0.key[0], model: $0.key[1], total: sum($0.value)) }
            .sorted { ($1.total.tokens, $0.id) < ($0.total.tokens, $1.id) }
        return summary
    }

    /// `2027-01-08`，往前数 `back` 天
    private static func key(_ date: Date, back: Int = 0, calendar: Calendar) -> String {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        let day = gregorian.dateComponents([.year, .month, .day], from: gregorian.date(byAdding: .day, value: -back, to: date) ?? date)
        return String(format: "%04d-%02d-%02d", day.year ?? 0, day.month ?? 0, day.day ?? 0)
    }
}

extension UsageBook: Codable {
    public init(from decoder: any Decoder) throws { rows = try decoder.singleValueContainer().decode([Row].self) }
    public func encode(to encoder: any Encoder) throws {
        var box = encoder.singleValueContainer()
        try box.encode(rows)
    }
}

extension UsageBook.Row: Codable {
    private enum Key: String, CodingKey { case day, service, model }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: Key.self)
        self.init(day: try box.decode(String.self, forKey: .day), service: try box.decode(String.self, forKey: .service), model: try box.decode(String.self, forKey: .model), total: try UsageBook.Total(from: decoder))
    }

    func encode(to encoder: any Encoder) throws {
        var box = encoder.container(keyedBy: Key.self)
        try box.encode(day, forKey: .day)
        try box.encode(service, forKey: .service)
        try box.encode(model, forKey: .model)
        try total.encode(to: encoder)
    }
}
