import Foundation
import Testing
@testable import PetCore

@Suite struct ProfileTests {
    private let full = UserProfile(name: "阿远", age: 30, about: "做产品的，养了只叫年糕的猫。说话直接点。")
    private let sheet = CharacterSheet(name: "小克", persona: "温柔")

    // MARK: 存取

    @Test func oldConfigHasNoProfile() throws {
        #expect(try JSONDecoder().decode(PetConfig.self, from: Data(#"{"character":"claude"}"#.utf8)).me.isEmpty)
    }

    @Test func profileSurvivesSaving() throws {
        var config = PetConfig()
        config.me = full
        #expect(try JSONDecoder().decode(PetConfig.self, from: JSONEncoder().encode(config)).me == full)
    }

    @Test func handEditedNonsenseIsCleanedUp() throws {
        let raw = #"{"me":{"name":"  阿\n远  ","age":999,"about":"\n 你好 \n"}}"#
        #expect(try JSONDecoder().decode(PetConfig.self, from: Data(raw.utf8)).me == UserProfile(name: "阿 远", age: nil, about: "你好"))
        #expect(try JSONDecoder().decode(PetConfig.self, from: Data(#"{"me":{}}"#.utf8)).me.isEmpty)
    }

    @Test func tooLongIsCutNotRejected() {
        let long = UserProfile(name: String(repeating: "长", count: 99), about: String(repeating: "字", count: 999)).cleaned
        #expect(long.name.count == UserProfile.maxName && long.about.count == UserProfile.maxAbout)
    }

    // MARK: 年龄怎么填

    @Test(arguments: [("", nil), ("  ", nil), ("30", 30), (" 30 岁", 30), ("３０", 30), ("1", 1), ("120", 120)] as [(String, Int?)])
    func acceptsAge(text: String, age: Int?) throws { #expect(try UserProfile.age(from: text) == age) }

    @Test(arguments: ["0", "121", "-3", "三十", "30.5", "abc"])
    func rejectsAge(text: String) { #expect(throws: ToolError.self) { try UserProfile.age(from: text) } }

    // MARK: 用在哪

    @Test func emptyProfileLeavesPromptsAlone() {
        #expect(UserProfile().card == nil)
        let plain = PromptBuilder.systemPrompt(sheet, tools: false, history: ChatHistory())
        #expect(PromptBuilder.systemPrompt(sheet, tools: false, history: ChatHistory(), me: UserProfile()) == plain && !plain.contains("自己填的"))
    }

    @Test func onlyFilledPartsAreMentioned() throws {
        let card = try #require(UserProfile(name: "", age: 30, about: "").card)
        #expect(card.contains("30 岁") && !card.contains("名字") && !card.contains("描述"))
    }

    @Test func everyPromptKnowsWhoYouAre() throws {
        let chat = PromptBuilder.systemPrompt(sheet, tools: true, history: ChatHistory(), memories: ["1. 对方叫小远"], me: full)
        let item = try FollowUpBook().adding("周五演示", day: "2027-01-08", hour: 10, now: Date(timeIntervalSince1970: 1_798_600_000)).item
        for prompt in [chat, DiaryPrompt.systemPrompt(sheet, me: full), FollowUpPrompt.material(item, memories: [], me: full, now: Date()), MemoryPrompt.material([], book: MemoryBook(), me: full, now: Date())] {
            #expect(prompt.contains("阿远") && prompt.contains("30 岁") && prompt.contains("年糕"))
        }
        // 你亲手填的比她自己记的靠得住
        #expect(chat.contains("以这里为准"))
    }

    @Test func minorsAreTreatedAsMinors() throws {
        #expect(try #require(UserProfile(age: 15).card).contains("未成年"))
        #expect(try !#require(UserProfile(age: 18).card).contains("未成年"))
        #expect(try !#require(UserProfile(name: "阿远").card).contains("未成年"))
    }
}
