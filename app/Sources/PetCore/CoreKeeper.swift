import Foundation

/// 核心退出后隔多久再拉起来。连着几次一起来就倒，就先不拉了，免得反复折腾。
struct RestartPlan: Equatable, Sendable {
    /// 稳稳跑过这么久，之前的失败就不算了
    static let steady: Duration = .seconds(600)

    private let waits: [Duration]
    private let failures: Int

    init(waits: [Duration]) { self.init(waits: waits, failures: 0) }
    private init(waits: [Duration], failures: Int) { (self.waits, self.failures) = (waits, failures) }

    /// `wait` 是 nil 就是不再拉了
    func afterRunning(_ time: Duration) -> (next: RestartPlan, wait: Duration?) {
        let count = time >= Self.steady ? 0 : failures
        return (RestartPlan(waits: waits, failures: count + 1), count < waits.count ? waits[count] : nil)
    }
}

/// 看着共用核心：启动它、隔一会儿问一声、倒了拉起来、电脑睡醒时马上确认它还在。
public actor CoreKeeper {
    public enum State: Equatable, Sendable {
        case off, starting, waiting
        case running(pid: Int)
        case gaveUp
    }

    public struct Pace: Sendable {
        /// 隔多久问一声；没回的话隔多久再问；一次等多久
        let beat, recheck, patience: Duration
        let waits: [Duration]

        public init(beat: Duration = .seconds(30), recheck: Duration = .seconds(1), patience: Duration = .seconds(10), waits: [Duration] = [.seconds(1), .seconds(5), .seconds(30), .seconds(120)]) {
            (self.beat, self.recheck, self.patience, self.waits) = (beat, recheck, patience, waits)
        }
    }

    /// 连着这么多次没回话才算卡住：电脑睡着时正好在等的那一次，醒来会直接算超时
    private static let maxMisses = 2

    public private(set) var state = State.off
    private let order: CoreOrder
    private let talk: CoreTalk
    private let pace: Pace
    private let log: @Sendable (String) -> Void
    private var loop: Task<Void, Never>?
    private var nap: Task<Void, Never>?
    private var isFreshlyAwake = false
    private var link: CoreLink?

    public init(_ order: CoreOrder, talk: CoreTalk, pace: Pace = Pace(), log: @escaping @Sendable (String) -> Void) { (self.order, self.talk, self.pace, self.log) = (order, talk, pace, log) }

    /// 要它办一件事；没在跑就抛错
    @discardableResult
    public func ask(_ method: String, _ params: [String: JSONValue] = [:], patience: Duration? = nil) async throws -> JSONValue {
        guard let link, link.isOpen else { throw LinkError(.crashed) }
        return try await link.ask(method, params, patience: patience)
    }

    /// 已经在跑、在等着重启就不用管；之前放弃了的再给一轮机会
    public func start() {
        guard state == .off || state == .gaveUp else { return }
        state = .starting
        loop = Task { await run() }
    }

    /// 电脑睡醒了：在跑的马上问一声，在等着重启的不等了，放弃了的再试试
    public func woke() {
        isFreshlyAwake = true
        wakeUp()
        if state == .gaveUp { start() }
    }

    /// 当场停掉，不等。马上又要打开的话，先等返回的这个
    @discardableResult
    public nonisolated func quit() -> Task<Void, Never> {
        defer { order.running.stopAll() }
        return Task { await stop() }
    }

    func stop() {
        loop?.cancel()
        wakeUp()
        (loop, state) = (nil, .off)
    }

    private func run() async {
        var plan = RestartPlan(waits: pace.waits)
        while !Task.isCancelled {
            let began = SuspendingClock.now
            let reason = await live()
            guard !Task.isCancelled else { return }
            let step = plan.afterRunning(began.duration(to: .now))
            plan = step.next
            guard let wait = step.wait else {
                state = .gaveUp
                return log("核心起不来，先不用它：\(reason)")
            }
            state = .waiting
            log("核心停了，马上再拉起来：\(reason)")
            await rest(wait)
        }
    }

    /// 跑到它倒下为止，返回原因
    private func live() async -> String {
        state = .starting
        do {
            let link = try await CoreLink.open(order, talk, patience: pace.patience) { [weak self] in Task { await self?.linkClosed() } }
            guard !Task.isCancelled else { link.close(); return "" }
            (self.link, state) = (link, .running(pid: link.pid))
            log("核心起来了，进程 \(link.pid)")
            await talk.onTurn(link.hello)
            let reason = await watch(link)
            self.link = nil
            link.close()
            await talk.onTurn(nil)
            await gone(link.pid)
            return reason
        } catch {
            return Self.tail(error)
        }
    }

    private func watch(_ link: CoreLink) async -> String {
        var misses = 0
        while !Task.isCancelled {
            // 刚连上就退出的，不用等到下一次心跳
            if link.isOpen { await rest(misses > 0 ? pace.recheck : pace.beat) }
            guard !Task.isCancelled else { break }
            let asked = ContinuousClock.now
            do {
                try await link.ask("ping")
                if isFreshlyAwake { log("核心还在，\(asked.duration(to: .now).formatted(.units(allowed: [.milliseconds]))) 就回话了") }
                (misses, isFreshlyAwake) = (0, false)
            } catch {
                guard link.isOpen else { return "它自己退出了 \(Self.tail(error))" }
                misses += 1
                if misses >= Self.maxMisses { return "没有回应" }
            }
        }
        return ""
    }

    /// 等旧的退干净，免得新旧两个同时在办事。卡住的最多三秒会被强行停掉
    private func gone(_ pid: Int) async {
        for _ in 0..<100 where kill(pid_t(pid), 0) == 0 { try? await Task.sleep(for: .milliseconds(50)) }
    }

    /// 歇一会儿；核心退出、电脑睡醒时会被提前叫起来。电脑睡着的时间不算
    private func rest(_ time: Duration) async {
        let nap = Task { _ = try? await Task.sleep(for: time, clock: .suspending) }
        self.nap = nap
        await nap.value
    }

    private func wakeUp() { nap?.cancel() }

    /// 只有正在跑的退出了才需要马上知道。没连上的那次也会叫到这里，那时该好好等着，不能把等待打断
    private func linkClosed() { if case .running = state { wakeUp() } }

    /// 报错往往很长，日志里只留最后一段
    private static func tail(_ error: any Error) -> String {
        guard let error = error as? LinkError else { return error.localizedDescription }
        return "\(error.trouble) \(error.message.trimmingCharacters(in: .whitespacesAndNewlines).suffix(300))"
    }
}
