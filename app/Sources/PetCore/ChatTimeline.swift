import Foundation

/// 聊天窗里从上到下的每一行：隔得久了插一行时间，不用每句都标。
public enum ChatTimeline {
    public enum Row: Equatable, Identifiable, Sendable {
        /// `id` 用后面那句话的编号，前面的旧消息滚掉时不会认错
        case time(UUID, String)
        case message(ChatMessage)

        public var id: String {
            switch self {
            case let .time(id, _): "time-\(id)"
            case let .message(message): message.id.uuidString
            }
        }
    }

    static let gap: TimeInterval = 15 * 60

    public static func rows(_ messages: [ChatMessage], now: Date, calendar: Calendar = .civil) -> [Row] {
        zip(messages, [nil] + messages.map { Optional($0.date) }).flatMap { message, previous -> [Row] in
            let isNear = previous.map { message.date.timeIntervalSince($0) < gap && calendar.isDate(message.date, inSameDayAs: $0) } ?? false
            return isNear ? [.message(message)] : [.time(message.id, label(of: message.date, now: now, calendar: calendar)), .message(message)]
        }
    }

    static func label(of date: Date, now: Date, calendar: Calendar) -> String {
        let time = LocalDate.time(date, calendar: calendar)
        if calendar.isDate(date, inSameDayAs: now) { return time }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) { return L("昨天 {time}", ["time": time]) }
        let isThisYear = calendar.component(.year, from: date) == calendar.component(.year, from: now)
        return "\(LocalDate.day(date, hasYear: !isThisYear, calendar: calendar)) \(time)"
    }
}

/// 她说的网址可以直接点开；只认 http 和 https，别的地址不给点。
public enum ChatLinks {
    public static func linked(_ text: String) -> AttributedString {
        var result = AttributedString(text)
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return result }
        for match in detector.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let url = match.url, ["http", "https"].contains(url.scheme?.lowercased()), let range = Range(match.range, in: text),
                  // 没写协议头的（a.com）不算，免得把普通文字变成链接
                  text[range].lowercased().hasPrefix("http"),
                  let lower = AttributedString.Index(range.lowerBound, within: result), let upper = AttributedString.Index(range.upperBound, within: result) else { continue }
            result[lower..<upper].link = url
        }
        return result
    }
}
