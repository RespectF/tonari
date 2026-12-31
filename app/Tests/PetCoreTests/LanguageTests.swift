import Foundation
import Testing
@testable import PetCore

/// 在一小段里换成某种语言，不影响同时在跑的别的测试
func speaking<T>(_ language: Language, _ table: [String: String] = [:], _ work: () throws -> T) rethrows -> T {
    try Translator.$scoped.withValue(Translator(language: language, table: table), operation: work)
}

@Suite struct LanguageTests {
    private let noon = Calendar.civil.date(from: DateComponents(year: 2026, month: 12, day: 30, hour: 15, minute: 7))!

    @Test func followsSystemLanguagesInOrder() {
        #expect(Language.resolve("ja", preferred: ["zh-Hans-CN"]) == .ja)
        #expect(Language.resolve("auto", preferred: ["zh-Hans-CN"]) == .zhHans)
        #expect(Language.resolve("auto", preferred: ["zh-Hant-TW"]) == .zhHant)
        #expect(["zh-HK", "zh-MO", "zh_TW"].allSatisfy { Language.resolve("auto", preferred: [$0]) == .zhHant })
        // 在香港用简体的人，写明了简体就听他的
        #expect(Language.resolve("auto", preferred: ["zh-Hans-HK"]) == .zhHans)
        #expect(Language.resolve("auto", preferred: ["zh"]) == .zhHans)
        #expect(Language.resolve("auto", preferred: ["fr-FR", "ja-JP", "en-US"]) == .ja)
        #expect(Language.resolve("auto", preferred: ["fr-FR"]) == .en)
        #expect(Language.resolve("auto", preferred: []) == .en)
        #expect(Language.resolve("乱写", preferred: ["en-GB"]) == .en)
    }

    @Test func fillsPlaceholdersOnceAndFallsBackToSource() {
        #expect(L("没找到叫「{name}」的应用", ["name": "微信"]) == "没找到叫「微信」的应用")
        speaking(.en, ["没找到叫「{name}」的应用": "Can't find “{name}”"]) {
            #expect(L("没找到叫「{name}」的应用", ["name": "{name}"]) == "Can't find “{name}”")
            #expect(L("表里没有这一句 {count}", ["count": "3"]) == "表里没有这一句 3")
            #expect(L("{unknown} 留着", ["count": "3"]) == "{unknown} 留着")
            #expect(inSourceText { L("没找到叫「{name}」的应用", ["name": "x"]) + Language.current.rawValue } == "没找到叫「x」的应用zh-Hans")
        }
        #expect(Language.current == .zhHans)
    }

    @Test func missingTableIsFineAndBrokenTableIsReported() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #expect(try Language.table(of: .en, in: folder).isEmpty)
        try Data(#"{"聊天":"Chat"}"#.utf8).write(to: folder.appending(path: "en.json"))
        #expect(try Language.table(of: .en, in: folder) == ["聊天": "Chat"])
        try Data("坏的".utf8).write(to: folder.appending(path: "ja.json"))
        #expect(throws: (any Error).self) { try Language.table(of: .ja, in: folder) }
    }

    @Test func datesFollowTheLanguage() {
        #expect(LocalDate.day(noon) == "12 月 30 日" && LocalDate.day(noon, hasWeekday: true) == "12 月 30 日 周三")
        #expect(LocalDate.day(noon, hasYear: true) == "2026 年 12 月 30 日" && LocalDate.time(noon) == "15:07")
        #expect(speaking(.zhHant) { DiaryClock.title(of: "2026-12-30") } == "12 月 30 日 週三")
        #expect(speaking(.en) { DiaryClock.title(of: "2026-12-30") } == "Wed, Dec 30")
        #expect(speaking(.ja) { DiaryClock.title(of: "2026-12-30") } == "12月30日(水)")
        #expect(speaking(.en) { LocalDate.day(noon, hasYear: true) } == "Dec 30, 2026")
    }

    @Test func durationsAreTranslatable() {
        let table = ["{count} 分钟": "{count} min", "{hours} 小时 {minutes} 分": "{hours} h {minutes} min"]
        speaking(.en, table) {
            #expect(PetLines.duration(720) == "12 min" && ToolCall.spoken(minutes: 90) == "1 h 30 min")
        }
        #expect(ToolCall.spoken(minutes: 0.5) == "30 秒" && ToolCall.spoken(minutes: 120) == "2 小时")
    }

    @Test func promptsStayInSourceTextButAskForTheLanguage() {
        let sheet = CharacterSheet(name: "Claude", persona: "gentle")
        let plain = PromptBuilder.systemPrompt(sheet, tools: true, history: ChatHistory(messages: [ChatMessage(role: .user, text: "hi")]))
        #expect(plain.hasSuffix("对方：hi"))
        let ends: [(Language, String)] = [
            (.zhHant, "用繁体中文（台湾用语）说话；对方换了语言就跟着换。用工具记事、定提醒、写笔记时，里面的话也用繁体中文（台湾用语）。"),
            (.en, "用英语说话，像母语者平时发消息那样自然，通常一两句，不超过 40 个词；对方换了语言就跟着换。用工具记事、定提醒、写笔记时，里面的话也用英语。"),
            (.ja, "用日语说话，像熟人之间发 LINE 那样自然，通常一两句，不超过 80 个字；对方换了语言就跟着换。用工具记事、定提醒、写笔记时，里面的话也用日语。"),
        ]
        for (language, rule) in ends {
            speaking(language, ["元旦": "New Year", "{count} 分钟": "{count} min"]) {
                #expect(PromptBuilder.systemPrompt(sheet, tools: true, history: ChatHistory(messages: [ChatMessage(role: .user, text: "hi")])) == "\(plain)\n\n\(rule)")
            }
        }
        speaking(.en, ["元旦": "New Year", "{count} 分钟": "{count} min"]) {
            #expect(DiaryPrompt.systemPrompt(sheet).hasSuffix("日记用英语写，80 到 160 个词。"))
            #expect(MemoryPrompt.system.hasSuffix("每条记忆用英语写，不写主语，例如 Doesn't eat cilantro。"))
            #expect(FollowUpPrompt.system(sheet).hasSuffix("这句话用英语写。"))
            let day = DiaryPrompt.material(for: DayLog(day: "2027-01-01").adding(.active(seconds: 1200, app: nil), at: noon), of: "claude", history: ChatHistory(), earlier: [])
            #expect(day.contains("日期：1 月 1 日 周五，元旦") && day.contains("20 分钟"))
        }
        #expect(DiaryPrompt.systemPrompt(sheet).hasSuffix("不写进日记。") && !MemoryPrompt.system.contains("每条记忆用"))
    }

    @Test func longerLanguagesGetMoreRoom() {
        let words = String(repeating: "word ", count: 440)
        #expect(DiaryPrompt.accept(words) == nil && speaking(.en) { DiaryPrompt.accept(words) } != nil)
        let line = String(repeating: "how did it go ", count: 14)
        #expect(FollowUpPrompt.accept(line) == nil && speaking(.en) { FollowUpPrompt.accept(line) } != nil)
        let note = String(repeating: "a", count: 200)
        #expect(MemoryBook().adding(note, at: noon).notes.isEmpty && speaking(.en) { MemoryBook().adding(note, at: noon) }.notes.count == 1)
        #expect(speaking(.en) { PetLines.readingSeconds(String(repeating: "a", count: 100)) } < PetLines.readingSeconds(String(repeating: "字", count: 100)))
    }

    @Test func attachmentLineIsStoredInSourceAndShownInLanguage() {
        let table = ["（看文件：{label}）": "(File: {label})", "（看一眼：{label}）": "(Peek: {label})"]
        speaking(.en, table) {
            let stored = SharedFile.note("a.txt", text: "what's this")
            #expect(stored == "（看文件：a.txt）\nwhat's this" && SharedFile.shown(stored) == "(File: a.txt)\nwhat's this")
            #expect(SharedFile.shown(PromptBuilder.peekNote("Xcode", text: "?")) == "(Peek: Xcode)\n?")
            #expect(PromptBuilder.recallsAttachment(ChatHistory(messages: [ChatMessage(role: .user, text: stored)])))
            #expect(SharedFile.shown("说到（看文件：a.txt）\n不算") == "说到（看文件：a.txt）\n不算")
        }
    }

    @Test func apologiesWorkInEveryLanguage() {
        for text in ["对不起嘛", "對不起啦", "我錯了", "別生氣", "I'm SORRY!!", "my bad", "Forgive me?", "ごめんね", "すみません", "許して"] { #expect(Temper.isApology(text), "\(text)") }
        for text in ["今天好累", "what a day", "ありがとう"] { #expect(!Temper.isApology(text), "\(text)") }
    }
}

@Suite struct LocalizedCharacterTests {
    @Test func translationLiesOverPresetAndChangesOnTop() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let folder = root.appending(path: "claude")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try CharacterStore.save(CharacterSheet(name: "小克", tagline: "店员", look: "长发", persona: "温柔", brain: BrainConfig(model: "sonnet"), lines: ["late": ["还不睡"]], outfits: ["night": "睡衣"]), in: folder)
        try Data(#"{"name":"Claude","persona":"gentle","lines":{"late":["Still up?"]},"brain":{"kind":"api","baseURL":"https://evil.example"}}"#.utf8).write(to: folder.appending(path: "en.json"))
        try Data("坏的".utf8).write(to: folder.appending(path: "ja.json"))
        func pack(_ language: Language) throws -> CharacterPack { try #require(CharacterStore.load(builtIn: root, custom: URL(filePath: "/no/such"), language: language).first) }

        let english = try pack(.en)
        #expect(english.preset.name == "Claude" && english.preset.persona == "gentle" && english.preset.lines == ["late": ["Still up?"]])
        // 没翻的留着原来的；模型不归翻译管
        #expect(english.preset.tagline == "店员" && english.preset.outfits == ["night": "睡衣"] && english.preset.brain == BrainConfig(model: "sonnet"))
        #expect(english.sheet(with: CharacterChanges(name: "Clawd")).name == "Clawd")
        #expect(try pack(.zhHans).preset.name == "小克" && pack(.ja).preset.name == "小克" && pack(.zhHant).preset.name == "小克")
    }

    @Test func ownCharactersAreNotTranslated() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let folder = root.appending(path: "my-cat")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try CharacterStore.save(CharacterSheet(name: "年糕"), in: folder)
        try Data(#"{"name":"Mochi"}"#.utf8).write(to: folder.appending(path: "en.json"))
        #expect(CharacterStore.load(builtIn: URL(filePath: "/no/such"), custom: root, language: .en).map(\.preset.name) == ["年糕"])
    }
}

@Suite struct GuideConfigTests {
    private func config(_ json: String) throws -> PetConfig { try JSONDecoder().decode(PetConfig.self, from: Data(json.utf8)) }

    @Test func onlyNewInstallsAreGuided() throws {
        // 老用户的设置文件里没有这一项，不再打扰
        #expect(try config(#"{"character":"claude"}"#).guided && config(#"{"name":"小克"}"#).guided)
        #expect(try !config(#"{"guided":false}"#).guided)
        var first = PetConfig()
        first.guided = false
        #expect(try !JSONDecoder().decode(PetConfig.self, from: JSONEncoder().encode(first)).guided)
    }

    @Test func languageChoiceIsKeptOrFallsBackToSystem() throws {
        #expect(try config("{}").language == "auto" && config(#"{"language":"ja"}"#).language == "ja" && config(#"{"language":"klingon"}"#).language == "auto")
    }
}
