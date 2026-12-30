import AppKit

let arguments = CommandLine.arguments
if let flag = arguments.firstIndex(of: "--mcp"), arguments.count > flag + 1 {
    ToolRelay.run(path: arguments[flag + 1])
} else if !SelfCheck.runIfAsked(arguments) {
    MainActor.assumeIsolated {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        withExtendedLifetime(delegate) { app.run() }
    }
}
