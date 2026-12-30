import Foundation
import Testing
@testable import PetCore

@Suite struct PluginSourceTests {
    private let app = URL(filePath: "/Applications/邻桌.app/Contents/Resources")

    @Test func builtFromSourceUsesTheCheckout() {
        let found = PluginSource.locate(stamped: "/Users/me/tonari", resources: app) { $0.hasPrefix("/Users/me/tonari/") }
        #expect(found == .found("/Users/me/tonari"))
    }

    @Test func downloadedAppUsesItsOwnCopy() {
        let found = PluginSource.locate(stamped: nil, resources: app) { $0 == "/Applications/邻桌.app/Contents/Resources/Plugin/scripts/connect.sh" }
        #expect(found.command(for: "claude") == "'/Applications/邻桌.app/Contents/Resources/Plugin/scripts/connect.sh' claude")
    }

    @Test func movedCheckoutFallsBackOrSaysMissing() {
        #expect(PluginSource.locate(stamped: "/gone", resources: app) { $0.hasPrefix("/Applications") } == .found("/Applications/邻桌.app/Contents/Resources/Plugin"))
        #expect(PluginSource.locate(stamped: "/gone", resources: app) { _ in false } == .missing)
        #expect(PluginSource.missing.command(for: "claude") == nil)
    }

    @Test func temporaryLocationIsNotHandedOut() {
        let moved = URL(filePath: "/private/var/folders/x/T/AppTranslocation/1234/d/邻桌.app/Contents/Resources")
        let found = PluginSource.locate(stamped: nil, resources: moved) { _ in true }
        #expect(found == .notInstalled && found.command(for: "codex") == nil)
    }

    @Test func quotesInTheFolderNameAreEscaped() {
        #expect(PluginSource.found("/a/it's here").command(for: "codex") == "'/a/it'\\''s here/scripts/connect.sh' codex")
    }
}
