import Foundation
import Testing
@testable import PetCore

@Suite struct UsageTests {
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        return calendar
    }
    private func at(_ month: Int, _ day: Int, _ hour: Int = 12) -> Date { calendar.date(from: DateComponents(year: 2027, month: month, day: day, hour: hour))! }
    private func used(_ model: String, _ input: Int, _ output: Int, _ cached: Int = 0) -> UsageBook.Record {
        UsageBook.Record(service: "api.deepseek.com", model: model, count: .init(input: input, output: output, cached: cached))
    }

    @Test func readsUsageHoweverItIsWritten() {
        let read = { (body: String) in APIReply().reading("data: " + body).reply.usage }
        #expect(read(#"{"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20}}"#) == .init(input: 100, output: 20, cached: 0))
        #expect(read(#"{"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":60}}}"#)?.cached == 60)
        #expect(read(#"{"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20,"prompt_cache_hit_tokens":50}}"#)?.cached == 50)
        #expect(read(#"{"choices":[{"delta":{},"usage":{"prompt_tokens":100,"completion_tokens":20,"cached_tokens":40}}]}"#)?.cached == 40)
        #expect(read(#"{"choices":[],"usage":null}"#) == nil && read(#"{"choices":[],"usage":{"prompt_tokens":"1"}}"#) == nil)
        let both = APIReply().reading(#"data: {"choices":[{"delta":{"content":"好"}}],"usage":{"prompt_tokens":1,"completion_tokens":2}}"#)
        #expect(both.delta == "好" && both.reply.text == "好" && both.reply.usage?.output == 2)
    }

    @Test func asksForUsageUnlessRefused() throws {
        let body = { (asks: Bool) in try JSONSerialization.jsonObject(with: APIChat.body(model: "m", messages: [], asksUsage: asks)) as? [String: Any] }
        let options = try body(true)?["stream_options"] as? [String: Bool]
        #expect(options == ["include_usage": true])
        #expect(try body(false)?["stream_options"] == nil)
        #expect(try APIChat.host(of: APIChat.base("http://localhost:11434/v1")) == "localhost:11434")
        #expect(try APIChat.host(of: APIChat.base("https://API.DeepSeek.com:443/v1")) == "api.deepseek.com" && APIChat.host(of: APIChat.base("http://[::1]:11434/v1")) == "[::1]:11434")
        let echoed = Data(#"{"error":"unknown field stream_options in {tools:[]}"}"#.utf8)
        #expect(APIChat.isAboutUsage(status: 400, body: echoed) && !APIChat.isAboutUsage(status: 400, body: Data("tools".utf8)))
    }

    @Test func addsUpByDayAndModel() {
        let steps = [(used("a", 1, 1), at(1, 31)), (used("a", 10, 0), at(2, 1)), (used("b", 500, 0), at(2, 3)), (used("a", 100, 20, 30), at(2, 7)), (used("a", 100, 20, 999), at(2, 7, 23)),
                     (UsageBook.Record(service: "api.deepseek.com", model: "a", count: nil), at(2, 7))]
        let book = steps.reduce(UsageBook()) { $0.adding($1.0, at: $1.1, calendar: calendar) }
        let view = book.summary(at: at(2, 7), calendar: calendar)
        #expect(book.rows.count == 4)
        let today = view.today
        #expect(today.input == 200 && today.output == 40 && today.cached == 130 && today.calls == 3 && today.missed == 1)
        #expect(view.week.input == 710 && view.month.input == 710)
        #expect(view.models.map(\.model) == ["b", "a"] && view.models[1].total.calls == 4)
        #expect(book.summary(at: at(2, 6), calendar: calendar).week.input == 511)
        #expect(book.adding(used("a", 1, 1), at: at(2, 7).addingTimeInterval(500 * 86_400), calendar: calendar).rows.count == 1)
    }

    @Test func survivesSavingAndReadsTheSameShapeAsWindows() throws {
        let file = FileManager.default.temporaryDirectory.appending(path: "usage-\(UUID()).json")
        defer { try? FileManager.default.removeItem(at: file) }
        #expect(try UsageBook.load(from: file) == UsageBook())
        let book = UsageBook().adding(used("a", 100, 20, 5), at: at(2, 7), calendar: calendar)
        try book.save(to: file)
        #expect(try UsageBook.load(from: file) == book)
        try Data("坏了".utf8).write(to: file)
        #expect(try UsageBook.open(file) == UsageBook() && !FileManager.default.fileExists(atPath: file.path))
        let kept = try FileManager.default.contentsOfDirectory(at: file.deletingLastPathComponent(), includingPropertiesForKeys: nil).filter { $0.lastPathComponent.hasPrefix(file.deletingPathExtension().lastPathComponent) }
        #expect(kept.count == 1)
        kept.forEach { try? FileManager.default.removeItem(at: $0) }
        try Data(#"[{"day":"2027-02-07","service":"s","model":"m","input":1,"output":2,"cached":0,"calls":1,"missed":0}]"#.utf8).write(to: file)
        #expect(try UsageBook.load(from: file).summary(at: at(2, 7), calendar: calendar).today.tokens == 3)
    }

    @Test func understandsWhatTheCoreReports() throws {
        let read = { (body: String) in UsageBook.Record(try JSONValue(parsing: Data(body.utf8))) }
        #expect(try read(#"{"service":"s","model":"m","input":3,"output":4,"cached":1}"#)?.count == .init(input: 3, output: 4, cached: 1))
        let unknown = try read(#"{"service":"s","model":"m","input":null,"output":null,"cached":null}"#)
        #expect(unknown != nil && unknown?.count == nil)
        #expect(try read(#"{"model":"m"}"#) == nil)
    }
}
