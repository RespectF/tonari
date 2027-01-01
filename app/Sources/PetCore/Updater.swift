import Foundation
import Observation

/// 更新要用到的外面的东西：问 GitHub、下载、拆开核对、换上
public protocol UpdateWork: Sendable {
    func latest() async throws -> AppRelease?
    /// 下到临时文件；`progress` 是 0 到 1
    func download(_ release: AppRelease, progress: @escaping @Sendable (Double) -> Void) async throws -> URL
    func unpack(_ package: URL, version: String) async throws -> AppSwap.Unpacked
    func replace(with next: AppSwap.Unpacked, pending: URL) throws
}

/// 自动更新：去 GitHub 看有没有新版，下好、核对过，等你不用电脑时换上。
/// 每个版本只自动换一次；没换成就等你自己点，免得反复重启。和 `windows/src/main/updates.js` 同一套规矩
@MainActor
@Observable
public final class Updater {
    public enum Phase: Equatable, Sendable { case idle, checking, loading, ready, installing }

    private static let (tick, first, every, retry) = (Duration.seconds(30), 60.0, 6 * 3600.0, 3600.0)
    private static let (sleepGap, afterWake) = (90.0, 180.0)

    public private(set) var phase = Phase.idle
    /// 正在下、已下好的那一版
    public private(set) var release: AppRelease?
    public private(set) var percent = 0
    public private(set) var trouble: String?
    /// 刚看过，没有新的
    public private(set) var isLatest = false
    private var tried: String?
    private var nextCheck = Date.distantFuture
    /// 上次什么时候看的；隔得太久说明电脑睡过，你多半刚打开它
    @ObservationIgnored private var lastLook: Date?
    @ObservationIgnored private var quietUntil = Date.distantPast
    @ObservationIgnored private var isWorking = false
    @ObservationIgnored private var loop: Task<Void, Never>?

    public let current: String
    /// 不为空就不能自动换
    public let obstacle: AppSwap.Obstacle?
    @ObservationIgnored private let shelf: UpdateShelf
    @ObservationIgnored private let work: any UpdateWork
    @ObservationIgnored private let log: (String) -> Void
    /// 开没开自动更新
    @ObservationIgnored public var isOn: () -> Bool = { false }
    /// 这会儿能不能关掉重开
    @ObservationIgnored public var isFree: () -> Bool = { false }
    /// 换好了，退出让新的打开
    @ObservationIgnored public var quit: () -> Void = {}

    public init(version: String, obstacle: AppSwap.Obstacle?, shelf: UpdateShelf, work: any UpdateWork, log: @escaping (String) -> Void = { _ in }) {
        (current, self.obstacle, self.shelf, self.work, self.log) = (version, obstacle, shelf, work, log)
        tried = shelf.tried
    }

    /// 下好了，等你不在时自动换
    public var willInstall: Bool { phase == .ready && isOn() && release.map { $0.version != tried } == true }

    /// 刚换上新版就返回 true，只有一次
    public func start(now: Date = Date()) -> Bool {
        try? FileManager.default.removeItem(at: shelf.pending)
        let isFresh = tried == current
        if isFresh {
            remember(nil)
            shelf.sweep()
        }
        guard obstacle == nil else { return isFresh }
        nextCheck = now.addingTimeInterval(Self.first)
        loop = Task { [weak self] in
            while (try? await Task.sleep(for: Self.tick)) != nil { await self?.look(at: Date()) }
        }
        return isFresh
    }

    public func stop() { loop?.cancel() }

    /// 隔一会儿叫一次：到时间就看有没有新的，下好了就看能不能换
    public func look(at now: Date) async {
        if let lastLook, now.timeIntervalSince(lastLook) > Self.sleepGap { quietUntil = now.addingTimeInterval(Self.afterWake) }
        lastLook = now
        guard isOn(), obstacle == nil, !isWorking else { return }
        if willInstall, now >= quietUntil, isFree() { await install(isAutomatic: true) }
        if now >= nextCheck { await check(now: now) }
    }

    /// 看一次，有新的就下好。已经下好一版的，只有更新的才换着下；连不上就留着手上这个
    public func check(now: Date = Date()) async {
        guard obstacle == nil, !isWorking, phase == .idle || phase == .ready else { return }
        isWorking = true
        defer { isWorking = false }
        let held = phase == .ready ? release : nil
        show(.checking, release: held)
        do {
            let found = try await work.latest()
            nextCheck = now.addingTimeInterval(Self.every)
            guard let found, AppRelease.isNewer(found.version, than: held?.version ?? current) else {
                if let held { showReady(held) } else { show(.idle, isLatest: true) }
                return
            }
            try await fetch(found)
            showReady(found)
        } catch {
            log("没更新成：\(error)")
            nextCheck = now.addingTimeInterval(Self.retry)
            if let held, shelf.has(held) { showReady(held) } else {
                show(.idle, trouble: error is UpdateShelf.WrongFile ? L("下载的文件不对，过会儿再试") : L("没连上 GitHub，过会儿再试"))
            }
        }
    }

    private func fetch(_ release: AppRelease) async throws {
        let shelf = shelf
        if await Task.detached(operation: { shelf.holds(release) }).value { return }
        show(.loading, release: release)
        let download = try await work.download(release) { [weak self] part in
            Task { @MainActor in
                let percent = min(100, max(0, Int(part * 100)))
                if let self, self.phase == .loading, percent > self.percent { self.percent = percent }
            }
        }
        try await Task.detached { try shelf.take(download, for: release) }.value
    }

    /// 换上。自动换的，都准备好了再看一眼你回来没有
    public func install(isAutomatic: Bool = false) async {
        guard phase == .ready, !isWorking, let release else { return }
        isWorking = true
        defer { isWorking = false }
        show(.installing, release: release)
        do {
            let shelf = shelf
            guard await Task.detached(operation: { shelf.holds(release) }).value else { throw UpdateShelf.WrongFile() }
            let next = try await work.unpack(shelf.file(for: release), version: release.version)
            guard !isAutomatic || isFree() else {
                next.discard()
                show(.ready, release: release)
                return
            }
            do {
                // 先记下试过这一版，换上去开不起来也不会没完没了地试
                try shelf.remember(tried: release.version)
                tried = release.version
                try work.replace(with: next, pending: shelf.pending)
            } catch {
                next.discard()
                throw error
            }
            quit()
        } catch {
            log("没装上新版：\(error)")
            nextCheck = Date().addingTimeInterval(Self.retry)
            show(.idle, trouble: L("没更新成，过会儿再试"))
        }
    }

    /// 截图用：直接摆成某个样子
    public func preview(_ phase: Phase, release: AppRelease? = nil, percent: Int = 0, trouble: String? = nil, isLatest: Bool = false) {
        show(phase, release: release, trouble: trouble, isLatest: isLatest)
        self.percent = percent
    }

    private func remember(_ version: String?) {
        tried = version
        do { try shelf.remember(tried: version) } catch { log("更新记录没存上：\(error)") }
    }

    private func showReady(_ release: AppRelease) {
        show(.ready, release: release, trouble: release.version == tried ? L("上次没更新成，点「现在更新」再试") : nil)
    }

    private func show(_ phase: Phase, release: AppRelease? = nil, trouble: String? = nil, isLatest: Bool = false) {
        (self.phase, self.release, self.trouble, self.isLatest, percent) = (phase, release, trouble, isLatest, 0)
    }
}
