import CryptoKit
import Foundation
import Testing
@testable import PetCore

private func answer(_ version: String = "0.14.0", digest: String? = nil, size: Int = 5, host: String = AppRelease.downloads, extra: [String: JSONValue] = [:]) -> JSONValue {
    let name = "Linzhuo-\(version)-mac-apple.zip"
    let file: [String: JSONValue] = ["name": .string(name), "digest": .string(digest ?? "sha256:" + String(repeating: "a", count: 64)), "size": .integer(size),
                                     "browser_download_url": .string(host + "v\(version)/\(name)")]
    return .object(["tag_name": .string("v\(version)"), "assets": .array([.object(["name": .string("别的.zip")]), .object(file)])].merging(extra) { $1 })
}

private struct Offline: Error {}

/// 假的 GitHub、解压和替换，记下都做了什么
private final class FakeWork: UpdateWork, @unchecked Sendable {
    var found: AppRelease?
    var isOffline = false
    var body = Data("hello".utf8)
    var unpackError: (any Error)?
    var replaceError: (any Error)?
    /// 解压的工夫你回来了
    private let lock = NSLock()
    private var isBackNow = false
    var comesBackWhileUnpacking = false
    var isBack: Bool { lock.withLock { isBackNow } }
    private(set) var (asked, downloaded, replaced) = (0, 0, 0)
    let stage = FileManager.default.temporaryDirectory.appending(path: "stage-\(UUID().uuidString)")

    func latest() async throws -> AppRelease? {
        asked += 1
        if isOffline { throw Offline() }
        return found
    }

    func download(_ release: AppRelease, progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        downloaded += 1
        let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try body.write(to: file)
        return file
    }

    func unpack(_ package: URL, version: String) async throws -> AppSwap.Unpacked {
        if let unpackError { throw unpackError }
        try FileManager.default.createDirectory(at: stage, withIntermediateDirectories: true)
        if comesBackWhileUnpacking { lock.withLock { isBackNow = true } }
        return AppSwap.Unpacked(app: stage.appending(path: "a.app"), stage: stage)
    }

    func replace(with next: AppSwap.Unpacked, pending: URL) throws {
        if let replaceError { throw replaceError }
        replaced += 1
    }
}

@MainActor
private struct Bench {
    let work = FakeWork()
    let shelf = UpdateShelf(folder: FileManager.default.temporaryDirectory.appending(path: "updates-\(UUID().uuidString)"))

    func release(_ version: String = "0.14.0", of text: String = "hello") -> AppRelease {
        let hash = SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
        return AppRelease(version: version, url: URL(string: AppRelease.downloads + "x.zip")!, size: text.utf8.count, hash: hash)
    }

    func updater(_ version: String = "0.13.1", obstacle: AppSwap.Obstacle? = nil, isOn: Bool = true, isFree: @escaping () -> Bool = { true }, quit: @escaping () -> Void = {}) -> Updater {
        let updater = Updater(version: version, obstacle: obstacle, shelf: shelf, work: work)
        (updater.isOn, updater.isFree, updater.quit) = ({ isOn }, isFree, quit)
        return updater
    }
}

@Suite struct AppReleaseTests {
    @Test func 版本按数字比_看不懂的不算新() {
        #expect(AppRelease.isNewer("0.13.10", than: "0.13.9"))
        #expect(AppRelease.isNewer("1.0.0", than: "0.99.99"))
        for next in ["0.13.1", "0.13.0", "0.14", "v0.14.0", "0.14.0-beta", ""] { #expect(!AppRelease.isNewer(next, than: "0.13.1")) }
    }

    @Test func 只认自己仓库里带校验码的正式安装包() {
        #expect(AppRelease(answer(), chip: .apple)?.version == "0.14.0")
        #expect(AppRelease(answer(), chip: .intel) == nil)
        #expect(AppRelease(answer(extra: ["draft": .bool(true)]), chip: .apple) == nil)
        #expect(AppRelease(answer(extra: ["prerelease": .bool(true)]), chip: .apple) == nil)
        #expect(AppRelease(answer(digest: "sha256:zz"), chip: .apple) == nil)
        #expect(AppRelease(answer(size: 0), chip: .apple) == nil)
        #expect(AppRelease(answer(size: 600_000_000), chip: .apple) == nil)
        #expect(AppRelease(answer(host: "https://example.com/"), chip: .apple) == nil)
        #expect(AppRelease(answer("../../x"), chip: .apple) == nil)
        #expect(AppRelease(.string("限流了"), chip: .apple) == nil)
    }
}

@MainActor @Suite struct UpdaterTests {
    @Test func 有新版就下好_等走开了才换上_换之前记下试过() async {
        let bench = Bench()
        var (isFree, quits) = (false, 0)
        bench.work.found = bench.release()
        let updater = bench.updater(isFree: { isFree }, quit: { quits += 1 })
        await updater.check()
        #expect(updater.phase == .ready && updater.willInstall && bench.shelf.holds(bench.release()))
        await updater.look(at: Date())
        #expect(bench.work.replaced == 0 && quits == 0)
        isFree = true
        await updater.look(at: Date())
        #expect(bench.work.replaced == 1 && quits == 1 && bench.shelf.tried == "0.14.0")
    }

    @Test func 新版开起来_只报一次喜_安装包和记号都清掉() throws {
        let bench = Bench()
        try bench.shelf.remember(tried: "0.14.0")
        try Data().write(to: bench.shelf.pending)
        try Data("hello".utf8).write(to: bench.shelf.file(for: bench.release()))
        let fresh = bench.updater("0.14.0")
        #expect(fresh.start())
        fresh.stop()
        #expect(!FileManager.default.fileExists(atPath: bench.shelf.pending.path) && !bench.shelf.holds(bench.release()))
        let again = bench.updater("0.14.0")
        #expect(!again.start())
        again.stop()
    }

    @Test func 没换成的那一版不再自动试_自己点还能换() async throws {
        let bench = Bench()
        try bench.shelf.remember(tried: "0.14.0")
        bench.work.found = bench.release()
        let updater = bench.updater()
        await updater.check()
        #expect(updater.phase == .ready && !updater.willInstall && updater.trouble != nil)
        await updater.look(at: Date())
        #expect(bench.work.replaced == 0)
        await updater.install()
        #expect(bench.work.replaced == 1)
    }

    @Test func 关着就不看也不换_自己点照样能用() async {
        let bench = Bench()
        bench.work.found = bench.release()
        let updater = bench.updater(isOn: false)
        _ = updater.start(now: .distantPast)
        await updater.look(at: Date())
        #expect(bench.work.asked == 0)
        await updater.check()
        await updater.look(at: Date())
        #expect(updater.phase == .ready && bench.work.replaced == 0)
        updater.stop()
    }

    @Test func 到时间才看_看过隔六小时_连不上隔一小时() async {
        let bench = Bench()
        let (updater, began) = (bench.updater(), Date())
        _ = updater.start(now: began)
        await updater.look(at: began.addingTimeInterval(59))
        #expect(bench.work.asked == 0)
        await updater.look(at: began.addingTimeInterval(61))
        #expect(bench.work.asked == 1 && updater.isLatest)
        await updater.look(at: began.addingTimeInterval(5 * 3600))
        #expect(bench.work.asked == 1)
        bench.work.isOffline = true
        await updater.look(at: began.addingTimeInterval(7 * 3600))
        #expect(bench.work.asked == 2 && updater.phase == .idle && updater.trouble != nil)
        await updater.look(at: began.addingTimeInterval(8.1 * 3600))
        #expect(bench.work.asked == 3)
        updater.stop()
    }

    @Test func 下载的内容不对_不装也不留着() async {
        let bench = Bench()
        bench.work.found = bench.release()
        bench.work.body = Data("hacked".utf8)
        let updater = bench.updater()
        await updater.check()
        #expect(updater.phase == .idle && updater.trouble != nil && !bench.shelf.holds(bench.release()))
    }

    @Test func 下好以后被换掉的不装() async throws {
        let bench = Bench()
        bench.work.found = bench.release()
        let updater = bench.updater()
        await updater.check()
        try Data("hacked".utf8).write(to: bench.shelf.file(for: bench.release()))
        await updater.install()
        #expect(updater.phase == .idle && updater.trouble != nil && bench.work.replaced == 0)
    }

    @Test func 准备的工夫你回来了_不换_临时文件清掉() async {
        let bench = Bench()
        bench.work.found = bench.release()
        bench.work.comesBackWhileUnpacking = true
        let updater = bench.updater(isFree: { [work = bench.work] in !work.isBack })
        await updater.check()
        await updater.look(at: Date())
        #expect(updater.phase == .ready && bench.work.replaced == 0 && bench.shelf.tried == nil)
        #expect(!FileManager.default.fileExists(atPath: bench.work.stage.path))
    }

    @Test func 换不上去_不退出_临时文件清掉_说清楚() async {
        let bench = Bench()
        var quits = 0
        bench.work.found = bench.release()
        bench.work.replaceError = Offline()
        let updater = bench.updater(quit: { quits += 1 })
        await updater.check()
        await updater.install()
        #expect(quits == 0 && updater.phase == .idle && updater.trouble != nil)
        #expect(!FileManager.default.fileExists(atPath: bench.work.stage.path))
    }

    @Test func 又出了更新的就改下新的_连不上就留着手上这个() async {
        let bench = Bench()
        bench.work.found = bench.release()
        let updater = bench.updater(isFree: { false })
        await updater.check()
        bench.work.isOffline = true
        await updater.check()
        #expect(updater.release?.version == "0.14.0" && updater.phase == .ready)
        (bench.work.isOffline, bench.work.found, bench.work.body) = (false, bench.release("0.15.0", of: "newer"), Data("newer".utf8))
        await updater.check()
        #expect(updater.release?.version == "0.15.0" && bench.work.downloaded == 2)
        #expect(!FileManager.default.fileExists(atPath: bench.shelf.file(for: bench.release()).path))
    }

    @Test func 新的下到一半断了_手上这个还在() async {
        let bench = Bench()
        bench.work.found = bench.release()
        let updater = bench.updater(isFree: { false })
        await updater.check()
        (bench.work.found, bench.work.body) = (bench.release("0.15.0", of: "newer"), Data("new".utf8))
        await updater.check()
        #expect(updater.phase == .ready && updater.release?.version == "0.14.0" && bench.shelf.holds(bench.release()))
    }

    @Test func 电脑刚醒先不换() async {
        let bench = Bench()
        let began = Date()
        bench.work.found = bench.release()
        let updater = bench.updater()
        await updater.check(now: began)
        await updater.look(at: began.addingTimeInterval(-7200))
        #expect(bench.work.replaced == 1)
        let other = Bench()
        other.work.found = other.release()
        var isFree = false
        let sleepy = other.updater(isFree: { isFree })
        await sleepy.check(now: began)
        await sleepy.look(at: began)
        isFree = true
        await sleepy.look(at: began.addingTimeInterval(3600))
        await sleepy.look(at: began.addingTimeInterval(3630))
        #expect(other.work.replaced == 0)
        for step in 1...7 { await sleepy.look(at: began.addingTimeInterval(3630 + Double(step) * 30)) }
        #expect(other.work.replaced == 1)
    }

    @Test func 下好过的重开后不再下() async {
        let bench = Bench()
        bench.work.found = bench.release()
        await bench.updater().check()
        let again = bench.updater()
        await again.check()
        #expect(again.phase == .ready && bench.work.downloaded == 1)
    }

    @Test func 不能自动换的_什么都不做() async {
        let bench = Bench()
        bench.work.found = bench.release()
        let updater = bench.updater(obstacle: .ownBuild)
        _ = updater.start(now: .distantPast)
        await updater.look(at: Date())
        await updater.check()
        #expect(bench.work.asked == 0 && updater.phase == .idle)
    }
}

private final class Seen: @unchecked Sendable {
    private let lock = NSLock()
    private var parts: [Double] = []
    var last: Double? { lock.withLock { parts.last } }
    func add(_ part: Double) { lock.withLock { parts.append(part) } }
}

@Suite struct AppSwapTests {
    private func folder() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appending(path: "swap-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    private func app(_ text: String, in folder: URL) throws -> URL {
        let app = folder.appending(path: "a.app")
        try FileManager.default.createDirectory(at: app, withIntermediateDirectories: true)
        try Data(text.utf8).write(to: app.appending(path: "what"))
        return app
    }

    @Test func 别人签的和没签的都不认() async throws {
        let home = try folder()
        let (old, stage) = (try app("旧", in: home), try folder())
        let swap = AppSwap(app: old, identifier: "local.desk-pet")
        #expect(!swap.isOurs(old) && !swap.isOurs(URL(fileURLWithPath: "/System/Applications/Calculator.app")))
        #expect(swap.obstacle == .ownBuild)
        #expect(AppSwap(app: URL(fileURLWithPath: "/private/var/x/AppTranslocation/1/d/a.app"), identifier: "").obstacle == .translocated)
        let package = stage.appending(path: "a.zip")
        _ = try await Command.run("/usr/bin/ditto", ["-c", "-k", "--keepParent", old.path, package.path], timeout: 20)
        await #expect(throws: AppSwap.Broken.self) { try await swap.unpack(package, version: "0.14.0") }
    }

    @Test func 对调以后_新的没开起来就换回旧的() async throws {
        let (home, stage) = (try folder(), try folder())
        let (old, next) = (try app("旧", in: home), try app("新", in: stage))
        let gone = try await Command.run("/bin/sh", ["-c", "echo $$"], timeout: 5)
        let pid = try #require(Int32(gone.output.trimmingCharacters(in: .whitespacesAndNewlines)))
        let pending = home.appending(path: "pending")
        try AppSwap(app: old, identifier: "x").replace(with: .init(app: next, stage: stage), pending: pending, process: pid, patience: 2)
        func what() -> String? { try? String(contentsOf: old.appending(path: "what"), encoding: .utf8) }
        #expect(what() == "新")
        for _ in 0..<100 where FileManager.default.fileExists(atPath: stage.path) { try await Task.sleep(for: .milliseconds(100)) }
        #expect(what() == "旧" && !FileManager.default.fileExists(atPath: pending.path) && !FileManager.default.fileExists(atPath: stage.path))
    }

    @Test func 下载报进度_比说好的大就不下() async throws {
        let home = try folder()
        let file = home.appending(path: "big.zip")
        try Data(repeating: 7, count: 30_000_000).write(to: file)
        let source = UpdateSource(swap: AppSwap(app: home, identifier: ""))
        let seen = Seen()
        let got = try await source.download(AppRelease(version: "1.0.0", url: file, size: 30_000_000, hash: "")) { seen.add($0) }
        #expect(try Data(contentsOf: got).count == 30_000_000 && seen.last == 1)
        try FileManager.default.removeItem(at: got)
        await #expect(throws: (any Error).self) { try await source.download(AppRelease(version: "1.0.0", url: file, size: 1000, hash: "")) { _ in } }
        await #expect(throws: (any Error).self) { try await source.download(AppRelease(version: "1.0.0", url: home.appending(path: "没有"), size: 1000, hash: "")) { _ in } }
    }

    @Test func 新的开起来了就留着_旧的清掉() async throws {
        let (home, stage) = (try folder(), try folder())
        let (old, next) = (try app("旧", in: home), try app("新", in: stage))
        let pending = home.appending(path: "pending")
        try AppSwap(app: old, identifier: "x").replace(with: .init(app: next, stage: stage), pending: pending, process: 999_999, patience: 20)
        try FileManager.default.removeItem(at: pending)
        for _ in 0..<100 where FileManager.default.fileExists(atPath: stage.path) { try await Task.sleep(for: .milliseconds(100)) }
        #expect(try String(contentsOf: old.appending(path: "what"), encoding: .utf8) == "新" && !FileManager.default.fileExists(atPath: stage.path))
    }
}
