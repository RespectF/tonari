import Foundation
import Testing
@testable import PetCore

@Suite struct FestivalTests {
    private let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        return calendar
    }()

    private func at(_ text: String) throws -> Date {
        let parts = text.split { "- :".contains($0) }.compactMap { Int($0) }
        return try #require(calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts.count > 3 ? parts[3] : 12, minute: parts.count > 4 ? parts[4] : 0)))
    }

    @Test(arguments: [
        ("2027-01-01", Festival.newYear), ("2027-02-05", .newYearsEve), ("2027-02-06", .springFestival), ("2027-02-20", .lantern),
        ("2027-04-05", .qingming), ("2027-05-01", .labor), ("2027-06-09", .dragonBoat), ("2027-08-08", .qixi),
        ("2027-09-15", .midAutumn), ("2027-10-01", .nationalDay), ("2027-12-25", .christmas),
        // 有闰月、除夕在腊月二十九的年份，以及清明不在 5 号的年份
        ("2025-01-28", .newYearsEve), ("2025-01-29", .springFestival), ("2025-10-06", .midAutumn), ("2026-02-16", .newYearsEve),
        ("2026-02-17", .springFestival), ("2024-04-04", .qingming), ("2026-04-05", .qingming), ("2028-04-04", .qingming), ("2028-05-28", .dragonBoat),
    ])
    func knowsTheDay(day: String, festival: Festival) throws {
        #expect(try Festival.on(at(day), timeZone: calendar.timeZone) == festival)
    }

    /// 2025 年闰六月、2028 年闰五月：闰月里的同一天不再过一次
    @Test(arguments: ["2026-12-30", "2027-02-07", "2027-04-04", "2027-12-24", "2028-06-27"])
    func ordinaryDays(day: String) throws { #expect(try Festival.on(at(day), timeZone: calendar.timeZone) == nil) }

    /// 10 月 1 日只是简体中文用户那边的国庆；写提示词时临时换回原文，也不能又过起来
    @Test func nationalDayIsOnlyForSimplifiedChinese() throws {
        let day = try at("2027-10-01")
        for language in Language.allCases {
            let expected: Festival? = language == .zhHans ? .nationalDay : nil
            speaking(language) {
                #expect(Festival.on(day, timeZone: calendar.timeZone) == expected, "\(language)")
                #expect(inSourceText { Festival.on(day, timeZone: calendar.timeZone) } == expected, "\(language)")
                #expect(inSourceText { inSourceText { Festival.on(day: "2027-10-01") } } == expected, "\(language)")
                #expect(FestivalPolicy.due(at: day, greeted: nil, calendar: calendar) == expected, "\(language)")
                #expect(PromptBuilder.userMessage("嗨", now: day, work: "", calendar: calendar).contains("国庆") == (expected != nil), "\(language)")
            }
        }
        // 别的节照过
        let autumn = try at("2027-09-15")
        speaking(.en) { #expect(Festival.on(autumn, timeZone: calendar.timeZone) == .midAutumn) }
    }

    @Test func everyYearHasEachFestivalOnce() throws {
        for year in [2026, 2027, 2028, 2033] {
            let start = try at("\(year)-01-01")
            let found = (0..<365).compactMap { calendar.date(byAdding: .day, value: $0, to: start).flatMap { Festival.on($0, timeZone: calendar.timeZone) } }
            #expect(Set(found).count == Festival.allCases.count && found.count == Festival.allCases.count, "\(year)：\(found.map(\.name))")
        }
    }

    @Test func greetsOncePerFestival() throws {
        let midnight = try at("2027-01-01 00:03")
        #expect(FestivalPolicy.due(at: midnight, greeted: nil, calendar: calendar) == .newYear)
        let mark = FestivalPolicy.mark(.newYear, on: midnight, calendar: calendar)
        #expect(try FestivalPolicy.due(at: at("2027-01-01 09:00"), greeted: mark, calendar: calendar) == nil)
        #expect(try FestivalPolicy.due(at: at("2028-01-01 09:00"), greeted: mark, calendar: calendar) == .newYear)
    }

    @Test(arguments: [("2027-01-01 00:20", false), ("2027-01-01 07:59", false), ("2027-01-01 08:00", true), ("2027-01-01 23:10", false),
                      ("2027-09-15 00:03", false), ("2027-09-15 10:00", true), ("2027-02-06 00:00", true)])
    func staysQuietAtNight(time: String, isDue: Bool) throws {
        let due = try FestivalPolicy.due(at: at(time), greeted: nil, calendar: calendar)
        #expect((due != nil) == isDue)
    }

    @Test func everyFestivalHasWordsAndAShow() {
        for festival in Festival.allCases {
            #expect(!PetLines().festival(festival, seed: 0).isEmpty)
            let show = festival.show
            #expect(show.fireworks || !show.falling.isEmpty || !show.rising.isEmpty)
        }
        #expect(PetLines(own: ["fest.newYear": ["嗨"]]).festival(.newYear, seed: 3) == "嗨")
    }

    @Test(arguments: Festival.allCases)
    func showStartsAndEndsCleanly(festival: Festival) {
        let scene = FestivalScene(festival.show, seed: 7)
        #expect((5...14).contains(scene.duration))
        #expect(scene.flakes(at: -0.1).isEmpty && scene.streaks(at: -0.1).isEmpty)
        #expect(scene.flakes(at: scene.duration + 0.01).isEmpty && scene.streaks(at: scene.duration + 0.01).isEmpty)
        // 中间每一刻都有东西看，而且都在画面里
        for time in stride(from: 1.5, through: 5.5, by: 0.25) {
            let (flakes, streaks) = (scene.flakes(at: time), scene.streaks(at: time))
            #expect(!flakes.isEmpty || !streaks.isEmpty, "\(festival.name) \(time) 秒")
            #expect(streaks.allSatisfy { (-0.05...1.05).contains($0.to.x) && (-0.05...1.05).contains($0.to.y) && (0...1).contains($0.alpha) && (0...1).contains($0.hue) })
        }
        #expect(FestivalScene(festival.show, seed: 7).flakes(at: 3) == scene.flakes(at: 3))
    }

    @Test(arguments: [
        ("2026-12-30 18:00", Outfit.winter), ("2026-12-30 22:00", .night), ("2026-12-31 07:00", .newYear), ("2027-01-01 23:30", .newYear), ("2027-01-02 12:00", .winter),
        ("2027-02-05 10:00", .springFestival), ("2027-02-12 10:00", .springFestival), ("2027-02-13 10:00", .winter), ("2027-02-20 10:00", .springFestival),
        ("2027-04-05 10:00", .spring), ("2027-06-09 10:00", .hanfu), ("2027-07-01 07:59", .night), ("2027-07-01 08:00", .summer), ("2027-08-08 23:00", .hanfu),
        ("2027-09-15 10:00", .hanfu), ("2027-10-01 10:00", .autumn), ("2027-12-24 20:00", .christmas), ("2027-12-26 10:00", .winter),
    ])
    func dressesForTheMoment(time: String, outfit: Outfit) throws {
        #expect(try Outfit.suited(to: at(time), calendar: calendar) == outfit)
    }

    @Test func choiceCanBeFixed() throws {
        let night = try at("2027-07-01 23:00")
        #expect(OutfitChoice("auto").outfit(at: night, calendar: calendar) == .night)
        #expect(OutfitChoice("usual").outfit(at: night, calendar: calendar) == nil)
        #expect(OutfitChoice("new-year").outfit(at: night, calendar: calendar) == .newYear)
        #expect(OutfitChoice("../../x") == .auto)
        for choice in [OutfitChoice.auto, .usual, .fixed(.hanfu)] { #expect(OutfitChoice(choice.rawValue) == choice) }
    }
}
