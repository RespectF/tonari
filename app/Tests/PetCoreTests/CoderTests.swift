import Foundation
import Testing
@testable import PetCore

/// 认出哪些编程助手装了、接上了没有，以及一键接上时的反应
@Suite struct CoderTests {
    private func withHome(_ work: (URL) throws -> Void) throws {
        let home = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: home) }
        try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
        try work(home)
    }

    private func write(_ text: String, to file: URL) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: file)
    }

    @Test func recognizesInstalledPlugins() throws {
        try withHome { home in
            let place = CoderPlace(home: home, environment: [:], harnessApp: home.appending(path: "no.app"))
            #expect(Coder.allCases.allSatisfy { !place.isConnected($0, plugin: "/x") })
            try write(#"{"version":2,"plugins":{"other@a":[{}]}}"#, to: home.appending(path: ".claude/plugins/installed_plugins.json"))
            #expect(!place.isConnected(.claude, plugin: "/x"))
            try write(#"{"version":2,"plugins":{"desk-pet@opc-local":[{}]}}"#, to: home.appending(path: ".claude/plugins/installed_plugins.json"))
            try write("{}", to: home.appending(path: ".codex/plugins/cache/opc-local/desk-pet/0.2.0/plugin.json"))
            #expect(place.isConnected(.claude, plugin: "/x") && place.isConnected(.codex, plugin: "/x"))
            // 换了配置目录的，看他自己指定的那个
            let moved = CoderPlace(home: home, environment: ["CLAUDE_CONFIG_DIR": "/no/such", "CODEX_HOME": "/no/such"], harnessApp: home)
            #expect(!moved.isConnected(.claude, plugin: "/x") && !moved.isConnected(.codex, plugin: "/x"))
        }
    }

    @Test func harnessCountsOnlyWithTheCurrentPath() throws {
        try withHome { home in
            let place = CoderPlace(home: home, environment: [:], harnessApp: home.appending(path: "no.app"))
            #expect(!place.isInstalled(.deepseek))
            let patch = home.appending(path: ".dsh/cordis.patch.yml")
            try write("- insert:\n    - {id: desk-pet-status, name: '/Apps/It''s here/integrations/deepseek-harness/desk-pet-status.mjs'}\n", to: patch)
            #expect(place.isInstalled(.deepseek))
            #expect(place.isConnected(.deepseek, plugin: "/Apps/It's here") && !place.isConnected(.deepseek, plugin: "/Apps/new"))
            try write("# - {id: desk-pet-status, name: '/Apps/new/integrations/deepseek-harness/desk-pet-status.mjs'}\n", to: patch)
            #expect(!place.isConnected(.deepseek, plugin: "/Apps/new"))
        }
    }

    @Test func picksTheReasonInYourLanguage() {
        let output = "没找到 codex 命令，先装 ChatGPT 桌面版或 Codex\nCan't find codex. Install the ChatGPT desktop app or Codex first\n"
        #expect(Coder.reason(in: output) == "没找到 codex 命令，先装 ChatGPT 桌面版或 Codex")
        #expect(speaking(.en) { Coder.reason(in: output) } == "Can't find codex. Install the ChatGPT desktop app or Codex first")
        // 对方自己报的错只有一种语言，有什么说什么
        #expect(Coder.reason(in: "\u{1B}[31mError: network down\u{1B}[0m\n") == "Error: network down")
        #expect(Coder.reason(in: "  \n") == nil)
    }
}

@Suite struct CommandTests {
    @Test func reportsOutputAndStatus() async throws {
        let result = try await Command.run("/bin/sh", ["-c", "echo 好; echo 坏 >&2; exit 3"], timeout: 10)
        #expect(result.status == 3 && result.output == "好\n" && result.errors == "坏")
    }

    /// 停的时候连它叫起来的程序一起停，不然会一直等它的输出
    @Test func timeoutAlsoStopsWhatItStarted() async {
        let start = Date()
        await #expect(throws: Command.TimedOut.self) { try await Command.run("/bin/sh", ["-c", "sleep 30 & sleep 30"], timeout: 0.5) }
        #expect(Date().timeIntervalSince(start) < 5)
    }

    /// 它自己做完了，留在后台的程序还开着，不用跟着等
    @Test func doesNotWaitForWhatStaysInTheBackground() async throws {
        let start = Date()
        let result = try await Command.run("/bin/sh", ["-c", "sleep 8 & echo 好"], timeout: 6)
        #expect(result.output == "好\n" && Date().timeIntervalSince(start) < 4)
    }

    /// 输出很长也读得全，不会卡住
    @Test func readsLongOutput() async throws {
        let result = try await Command.run("/bin/sh", ["-c", "head -c 300000 /dev/zero | tr '\\0' a"], timeout: 10)
        #expect(result.output.count == 300_000)
    }

    @Test func missingProgramThrows() async {
        await #expect(throws: (any Error).self) { try await Command.run("/no/such/program", [], timeout: 2) }
    }

    @Test func usesTheGivenEnvironment() async throws {
        let result = try await Command.run("/bin/sh", ["-c", "echo $PET"], environment: ["PET": "小克"], timeout: 10)
        #expect(result.output == "小克\n")
    }
}
