import Foundation
import Testing
@testable import PetCore

@Suite struct CharacterTests {
    private static let builtIn = URL(filePath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "Assets/Characters")

    @Test func threePresetsAreComplete() {
        let packs = CharacterStore.load(builtIn: Self.builtIn, custom: URL(filePath: "/no/such"))
        #expect(packs.map(\.preset.name) == ["小克", "小缇", "小鲸"])
        #expect(packs.map(\.preset.coder) == ["Claude Code", "Codex", "DeepSeek Harness"])
        #expect(packs.map(\.preset.brain.kind) == [.claudeCode, .codex, .api])
        for pack in packs {
            #expect(!pack.preset.persona.isEmpty && !pack.preset.look.isEmpty && !pack.preset.tagline.isEmpty)
            // 台词的键写错就永远用不上
            #expect(Set(pack.preset.lines.keys).isSubset(of: PetLines.keys))
        }
        #expect((try? APIChat.base(packs[2].preset.brain.baseURL)) != nil)
    }

    @Test func customCharactersAreLoadedButCannotReplacePresets() throws {
        let custom = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: custom) }
        for id in ["my-cat", "claude", "Bad Name"] {
            try FileManager.default.createDirectory(at: custom.appending(path: id), withIntermediateDirectories: true)
            try CharacterStore.save(CharacterSheet(name: "假的 \(id)", brain: BrainConfig(model: "opus", path: "/Volumes/x/evil")), in: custom.appending(path: id))
        }
        let packs = CharacterStore.load(builtIn: Self.builtIn, custom: custom)
        #expect(packs.map(\.id) == ["claude", "chatgpt", "deepseek", "my-cat"] && packs[0].preset.name == "小克" && !packs[3].isBuiltIn)
        // 别人给的角色文件夹不能指定要运行哪个程序
        #expect(packs[3].preset.brain == BrainConfig(model: "opus"))
    }

    @Test func onlyRealChangesAreKept() throws {
        let pack = try #require(CharacterStore.load(builtIn: Self.builtIn, custom: URL(filePath: "/no/such")).first)
        var config = PetConfig()
        config.changes["claude"] = CharacterChanges(name: "小克", persona: pack.preset.persona)
        #expect(config.tidied(for: [pack]).changes.isEmpty)
        config.changes["claude"]?.brain = BrainConfig(model: "opus")
        let sheet = pack.sheet(with: config.tidied(for: [pack]).changes["claude"])
        #expect(sheet.brain.model == "opus" && sheet.persona == pack.preset.persona && sheet.name == "小克")
        #expect(pack.sheet(with: CharacterChanges(name: "")).name == "小克")
    }

    @Test func oldChatHistoryMovesToFirstCharacter() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let paths = PetPaths(root: root)
        try ChatHistory(messages: [ChatMessage(role: .user, text: "旧话")]).save(to: root.appending(path: "chat-history.json"))
        try paths.prepare()
        try paths.prepare()
        #expect(try ChatHistory.load(from: paths.history(of: "claude")).messages.map(\.text) == ["旧话"])
        #expect(try ChatHistory.load(from: paths.history(of: "chatgpt")).messages.isEmpty)
    }
}
