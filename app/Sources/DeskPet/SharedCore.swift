import AppKit
import PetCore

/// 两端共用的核心，跑在单独的进程里，交代的事由它安排。App 里没带就什么都不做；倒了会自己再起来，不影响她。
@MainActor
final class SharedCore {
    private let keeper: CoreKeeper?
    private var observers: [any NSObjectProtocol] = []
    private var stopping: Task<Void, Never>?

    /// 这个 App 里带了没有
    var isBundled: Bool { keeper != nil }

    init(app: Bundle = .main, folder: URL, talk: CoreTalk) {
        keeper = CoreOrder.bundled(in: app, folder: folder).map { CoreKeeper($0, talk: talk, log: Log.note) }
    }

    func start() {
        guard let keeper, observers.isEmpty else { return }
        let center = NSWorkspace.shared.notificationCenter
        observers = [
            center.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { _ in Log.note("电脑要睡了") },
            center.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in
                Log.note("电脑醒了，问问核心还在不在")
                Task { await keeper.woke() }
            },
        ]
        Task { [stopping] in
            await stopping?.value
            await keeper.start()
        }
    }

    func stop() {
        guard !observers.isEmpty else { return }
        observers.forEach(NSWorkspace.shared.notificationCenter.removeObserver)
        observers = []
        stopping = keeper?.quit()
    }

    @discardableResult
    func ask(_ method: String, _ params: [String: JSONValue] = [:], patience: Duration? = nil) async throws -> JSONValue {
        guard let keeper else { throw LinkError(.crashed) }
        return try await keeper.ask(method, params, patience: patience)
    }
}
