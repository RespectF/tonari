import EventKit
import PetCore

/// 读系统「日历」里的日程，只看不改。第一次用时系统会弹窗问你。
enum CalendarReader {
    private static let key = "NSCalendarsFullAccessUsageDescription"
    /// 说明里没写用途的程序去要授权，会被系统直接关掉
    private static var isDeclared: Bool { Bundle.main.object(forInfoDictionaryKey: key) != nil }

    /// 再去要一次授权会不会弹窗：没问过的、只让写不让看的都会，在后台不能突然弹
    static var isSettled: Bool { ![.notDetermined, .writeOnly].contains(EKEventStore.authorizationStatus(for: .event)) }

    /// 你在跟前的时候先把授权问好
    @discardableResult
    static func askAccess() async -> Bool {
        guard isDeclared else { return false }
        if EKEventStore.authorizationStatus(for: .event) == .fullAccess { return true }
        return (try? await EKEventStore().requestFullAccessToEvents()) ?? false
    }

    static func read(from day: Date, days: Int, now: Date) async throws -> String {
        guard await askAccess() else { throw ToolError(L("系统没允许我看日历，要在 系统设置 → 隐私与安全性 → 日历 里打开")) }
        let range = Agenda.range(from: day, days: days)
        let events = await Task.detached {
            let store = EKEventStore()
            return store.events(matching: store.predicateForEvents(withStart: range.start, end: range.end, calendars: nil))
                .filter { $0.status != .canceled }
                .map { AgendaEvent(title: $0.title ?? "", place: $0.location ?? "", start: $0.startDate, end: $0.endDate, isAllDay: $0.isAllDay) }
        }.value
        return Agenda.describe(events, in: range, now: now)
    }
}
