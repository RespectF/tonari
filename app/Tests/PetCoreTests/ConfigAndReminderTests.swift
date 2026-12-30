import Foundation
import Testing
@testable import PetCore

@Suite struct ConfigAndReminderTests {
    private func decode(_ json: String) throws -> PetConfig { try JSONDecoder().decode(PetConfig.self, from: Data(json.utf8)) }

    @Test func missingKeysFallBackAndBadValuesAreClamped() throws {
        let config = try decode(#"{"pixelSize":4,"height":999,"breakMinutes":-5,"character":"../x"}"#)
        #expect(config.character == "claude" && config.changes.isEmpty && config.tools && config.memory && config.diary)
        #expect(config.height == 400 && config.appAwareness && config.breakMinutes == 0)
    }

    /// 0.4 的设置文件：名字、模型写在最外层，升级后归到小克名下
    @Test func oldConfigBecomesChangesOfFirstCharacter() throws {
        let old = try decode(#"{"name":"阿橙","model":"haiku","persona":"活泼","claudePath":"/x/claude","quiet":true,"height":200}"#)
        #expect(old.height == 240)
        #expect(try decode(#"{"character":"claude","height":200}"#).height == 200)
        let changes = try #require(old.changes["claude"])
        #expect(changes.name == "阿橙" && changes.persona == "活泼" && old.quiet)
        #expect(changes.brain == BrainConfig(kind: .claudeCode, model: "haiku", path: "/x/claude"))
        #expect(try decode(String(decoding: JSONEncoder().encode(old), as: UTF8.self)) == old)
    }

    @Test func savesAndRejectsBrokenFile() throws {
        let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        #expect(try PetConfig.load(from: file) == nil)
        try PetConfig().save(to: file)
        #expect(try PetConfig.load(from: file) == PetConfig())
        try Data("{".utf8).write(to: file)
        #expect(throws: (any Error).self) { try PetConfig.load(from: file) }
    }

    @Test func breakReminderRestartsAfterRest() {
        let noon = Calendar.current.startOfDay(for: Date()).addingTimeInterval(12 * 3600)
        var policy = ReminderPolicy()
        var fired: [Int] = []
        for minute in 0...120 {
            let idle: Double = (50...56).contains(minute) ? 400 : 0
            let step = policy.advanced(now: noon.addingTimeInterval(Double(minute) * 60), idleSeconds: idle, breakMinutes: 50)
            policy = step.policy
            if step.reminder == .takeBreak(minutes: 50) { fired.append(minute) }
        }
        #expect(fired == [107])
    }

    @Test func sleepingLaptopCountsAsRest() {
        let noon = Calendar.current.startOfDay(for: Date()).addingTimeInterval(12 * 3600)
        let before = ReminderPolicy().advanced(now: noon, idleSeconds: 0, breakMinutes: 50).policy
        let woke = before.advanced(now: noon.addingTimeInterval(4 * 3600), idleSeconds: 0, breakMinutes: 50)
        #expect(woke.reminder == nil)
    }

    @Test func lateNightSpeaksOncePerNight() {
        let oneAM = Calendar.current.startOfDay(for: Date()).addingTimeInterval(3600)
        let first = ReminderPolicy().advanced(now: oneAM, idleSeconds: 0, breakMinutes: 0)
        #expect(first.reminder == .lateNight)
        #expect(first.policy.advanced(now: oneAM.addingTimeInterval(60), idleSeconds: 0, breakMinutes: 0).reminder == nil)
    }

    @Test func linesReadNaturally() {
        #expect(PetLines.duration(0.2) == "1 秒")
        #expect(PetLines.duration(59.6) == "1 分钟")
        #expect(PetLines.duration(3600) == "1 小时")
        #expect(PetLines.duration(5400) == "1 小时 30 分")
        let focused = PetLines().text(for: .takeBreak(minutes: 50), focus: ("飞书", 62), seed: 0)
        #expect(focused == "在「飞书」里待了 62 分钟了，来，喝口水")
        #expect(!PetLines().text(for: .takeBreak(minutes: 50), focus: ("飞书", 5), seed: 0).contains("飞书"))
        #expect(PetLines().text(for: .needsYou(project: "OPC", hostApp: nil), seed: Int.min).contains("OPC"))
    }

    @Test func charactersSpeakTheirOwnLines() {
        let own = PetLines(own: ["finished": ["{project} 好了 {duration}"], "sulk": []])
        #expect(own.text(for: .finished(project: "{duration}", seconds: 60, hostApp: nil), seed: 3) == "{duration} 好了 1 分钟")
        #expect(!own.sulk(seed: 0).isEmpty && PetLines().greeting(name: "小鲸").contains("小鲸"))
    }

    @Test func locatorPrefersConfiguredPath() {
        #expect(ToolLocator.find("ls", configured: "/bin/ls") == "/bin/ls")
        #expect(ToolLocator.find("ls", configured: "/no/such", extra: ["/bin/ls"]) == nil)
        #expect(ToolLocator.find("no-such-tool", home: "/h", extra: ["/bin/ls"]) == "/bin/ls")
        #expect(ToolLocator.candidates("codex", configured: "", home: "/h").first == "/h/.local/bin/codex")
    }
}
