import Foundation
@testable import PetCore
import Synchronization
import Testing

/// 和 Windows 版共用的测试服务
private let script = URL(fileURLWithPath: #filePath).appending(path: "../../../../windows/test/outside-server.mjs").standardizedFileURL.path
private let node = ToolLocator.find("node")
private let names = ["stock.look", "stock.add", "盘点", "fail"]

/// 一个用完就删的文件夹，顺便管着测试里开的网址服务。
private final class Bench: Sendable {
    let folder = FileManager.default.temporaryDirectory.appending(path: "linzhuo-link-\(UUID().uuidString)")
    private let children = Mutex<[Int32]>([])

    init() throws { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }

    deinit {
        children.withLock { $0.forEach { kill($0, SIGTERM) } }
        try? FileManager.default.removeItem(at: folder)
    }

    func setting(_ environment: [String: String] = ProcessInfo.processInfo.environment) -> ProgramSetting { ProgramSetting(folder: folder, environment: environment) }

    func local(_ era: String, _ values: [String: String] = [:], isLegacy: Bool = false, patience: MCPLink.Patience = .init(probe: .milliseconds(400))) async throws -> MCPLink {
        let secrets = values.keys.map { ServerSecret(name: $0, place: .env) }
        return try await MCPLink.open(LinkOrder(how: .program(node ?? "node", [script, "stdio", era]), secrets: secrets, values: Dictionary(uniqueKeysWithValues: secrets.map { ($0.slot, values[$0.name] ?? "") }), isLegacy: isLegacy), setting: setting(), patience: patience)
    }

    func serve(_ era: String, _ environment: [String: String] = [:]) async throws -> Int {
        let (process, out) = (Process(), Pipe())
        process.executableURL = URL(fileURLWithPath: node ?? "/usr/bin/env")
        process.arguments = [script, "http", era]
        process.environment = ProcessInfo.processInfo.environment.merging(environment) { $1 }
        process.standardOutput = out
        try process.run()
        children.withLock { $0.append(process.processIdentifier) }
        for try await line in out.fileHandleForReading.bytes.lines { return try #require(Int(line)) }
        throw LinkError(.crashed)
    }

    func remote(_ port: Int, _ secret: (ServerSecret, String)? = nil, page: String = "mcp") async throws -> MCPLink {
        try await MCPLink.open(LinkOrder(how: .web(URL(string: "http://127.0.0.1:\(port)/\(page)")!), secrets: secret.map { [$0.0] } ?? [], values: secret.map { [$0.0.slot: $0.1] } ?? [:]), setting: setting())
    }
}

private func trouble(_ work: () async throws -> Void) async -> LinkError? {
    do { try await work(); return nil } catch { return error as? LinkError ?? LinkError(.unreachable, "别的错：\(error)") }
}

private func said(_ result: JSONValue) -> String { OutsideResult.text(of: result) }
private func look(_ link: MCPLink) async throws -> String { said(try await link.call("stock.look", .object(["item": .string("茶")]))) }

@Suite("连上外接服务", .enabled(if: node != nil), .serialized, .timeLimit(.minutes(1))) struct LinkTests {
    @Test("本机程序：新旧协议都能接上，能用，关了就退出", arguments: [("both", false), ("new", false), ("old", true), ("grumpy", true), ("mute", true)])
    func program(era: String, isLegacy: Bool) async throws {
        let bench = try Bench()
        let log = bench.folder.appending(path: "log")
        let link = try await bench.local(era, ["OUTSIDE_KEY": "k-123", "OUTSIDE_LOG": log.path])
        #expect(link.isLegacy == isLegacy && link.tools.compactMap { $0["name"]?.text } == names)
        #expect(try await look(link).hasPrefix("茶还有 42 件"))
        #expect(said(try await link.call("stock.add", .object(["item": .string("茶"), "count": .integer(2)]))).contains("44 件"))
        #expect(try await link.call("fail", .object([:]))["isError"] == .bool(true))
        #expect(try String(contentsOf: log, encoding: .utf8).contains(#""key":"k-123""#))
        link.close()
        #expect(await trouble { _ = try await look(link) }?.trouble == .crashed && !link.isOpen)
    }

    @Test("记得是旧版就直接握手；后来升级成只会新版的，也能接上") func remembered() async throws {
        let bench = try Bench()
        for (era, isLegacy) in [("grumpy", true), ("new", false)] {
            let link = try await bench.local(era, isLegacy: true)
            #expect(link.isLegacy == isLegacy)
            link.close()
        }
    }

    @Test("起不来时说清楚是没找到还是它自己报错；桌宠的环境变量不外传；它开的程序一起停") func starting() async throws {
        let bench = try Bench()
        func open(_ command: String, _ arguments: [String]) async throws -> MCPLink { try await MCPLink.open(LinkOrder(how: .program(command, arguments)), setting: bench.setting(ProcessInfo.processInfo.environment.merging(["LINZHUO_PRIVATE": "secret"]) { $1 }), patience: .init(probe: .milliseconds(400), connect: .seconds(2))) }
        #expect(await trouble { _ = try await open("no-such-program", []) }?.trouble == .missing)
        #expect(await trouble { _ = try await open("/usr", []) }?.trouble == .missing)
        let broken = await trouble { _ = try await bench.local("broken") }
        #expect(broken?.trouble == .crashed && broken?.message.contains("STOCK_API_KEY is required") == true)
        let told = await trouble { _ = try await open("/bin/sh", ["-c", "env >&2; exit 1"]) }?.message ?? ""
        #expect(told.contains("PATH=") && !told.contains("LINZHUO_PRIVATE"))
        let note = bench.folder.appending(path: "child")
        _ = await trouble { _ = try await open("/bin/sh", ["-c", "sleep 60 & echo $! > '\(note.path)'; wait"]) }
        let child = try #require(Int32(String(contentsOf: note, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)))
        for _ in 0..<40 where kill(child, 0) == 0 { try await Task.sleep(for: .milliseconds(100)) }
        #expect(kill(child, 0) != 0)
    }

    @Test("退出时，还在连的、赖着不走的也当场停掉") func quitting() async throws {
        let bench = try Bench()
        let (setting, note) = (bench.setting(), bench.folder.appending(path: "stubborn"))
        let opening = Task { await trouble { _ = try await MCPLink.open(LinkOrder(how: .program("/bin/sh", ["-c", "trap '' TERM; echo $$ > '\(note.path)'; while true; do sleep 1; done"])), setting: setting) } }
        for _ in 0..<100 where (try? String(contentsOf: note, encoding: .utf8))?.isEmpty != false { try await Task.sleep(for: .milliseconds(20)) }
        let child = try #require(Int32(String(contentsOf: note, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)))
        setting.running.stopAll()
        for _ in 0..<50 where kill(child, 0) == 0 { try await Task.sleep(for: .milliseconds(20)) }
        #expect(kill(child, 0) != 0)
        opening.cancel()
        _ = await opening.value
    }

    @Test("网址：两代协议都接得上，密钥放请求头、放网址里都行", arguments: ["both", "old", "new"]) func web(era: String) async throws {
        let bench = try Bench()
        let port = try await bench.serve(era, ["OUTSIDE_KEY": "k+1 3"])
        for (name, place, value) in [("Authorization", ServerSecret.Place.header, "Bearer k+1 3"), ("X-Key", .header, "k+1 3"), ("key", .query, "k+1 3")] {
            let link = try await bench.remote(port, (ServerSecret(name: name, place: place), value))
            #expect(link.isLegacy == (era == "old") && link.tools.compactMap { $0["name"]?.text } == names)
            #expect(try await look(link).contains("42"))
            link.close()
        }
    }

    @Test("网址连不上：分清要登录、密钥不对、没有这个服务、没开；跳去别处不跟") func webTroubles() async throws {
        let bench = try Bench()
        let away = try await bench.serve("both")
        let port = try await bench.serve("both", ["OUTSIDE_KEY": "k-123", "OUTSIDE_AWAY": "\(away)"])
        let key = ServerSecret(name: "X-Key", place: .header)
        #expect(await trouble { _ = try await bench.remote(port) }?.trouble == .locked)
        let wrong = await trouble { _ = try await bench.remote(port, (key, "wrong-key-1")) }
        #expect(wrong?.trouble == .locked && wrong?.message.contains("wrong-key-1") == false)
        #expect(await trouble { _ = try await bench.remote(port, (key, "k-123"), page: "other") }?.trouble == .nothing)
        #expect(await trouble { _ = try await bench.remote(1) }?.trouble == .unreachable)
        #expect(await trouble { _ = try await bench.remote(port, (key, "k-123"), page: "away") } != nil)
    }

    @Test("等太久、中途喊停、对方中途退出都会停下，不会一直挂着") func stopping() async throws {
        let bench = try Bench()
        let link = try await bench.local("both", patience: .init(call: .milliseconds(200)))
        let slow: JSONValue = .object(["ms": .integer(60_000)])
        let stopped = Task { try await link.call("盘点", slow) }
        try await Task.sleep(for: .milliseconds(20))
        stopped.cancel()
        await #expect(throws: CancellationError.self) { try await stopped.value }
        #expect(await trouble { _ = try await link.call("盘点", slow) }?.trouble == .slow)
        let quitting = try await bench.local("both", patience: .init(call: .seconds(5)))
        let pending = Task { await trouble { _ = try await quitting.call("盘点", slow) } }
        try await Task.sleep(for: .milliseconds(50))
        quitting.close()
        #expect(await pending.value?.trouble == .crashed && !quitting.isOpen)
        link.close()
    }

    @Test("连到一半喊停：马上断开，不等它回话") func abandoning() async throws {
        let bench = try Bench()
        let port = try await bench.serve("both")
        for connect in [{ try await bench.remote(port, page: "hang") }, { try await bench.local("mute", patience: .init(probe: .seconds(20))) }] as [@Sendable () async throws -> MCPLink] {
            let opening = Task { try await connect() }
            try await Task.sleep(for: .milliseconds(400))
            let start = ContinuousClock.now
            opening.cancel()
            await #expect(throws: CancellationError.self) { try await opening.value }
            #expect(ContinuousClock.now - start < .seconds(2))
        }
    }

    @Test("它一直报进度，就多等一会儿") func progress() async throws {
        let bench = try Bench()
        let body = """
        import json, sys, time
        for line in sys.stdin:
            m = json.loads(line)
            def say(x): print(json.dumps(dict(jsonrpc="2.0", **x)), flush=True)
            if m["method"] == "initialize": say(dict(id=m["id"], result=dict(protocolVersion="2025-06-18")))
            elif m["method"] == "tools/list": say(dict(id=m["id"], result=dict(tools=[dict(name="a")])))
            elif m["method"] == "tools/call":
                for _ in range(6):
                    time.sleep(0.15); say(dict(method="notifications/progress", params=dict(progressToken=m["params"]["_meta"]["progressToken"], progress=1)))
                say(dict(id=m["id"], result=dict(content=[dict(type="text", text="好了")])))
        """
        let link = try await MCPLink.open(LinkOrder(how: .program("/usr/bin/python3", ["-c", body]), isLegacy: true), setting: bench.setting(), patience: .init(call: .milliseconds(400)))
        #expect(said(try await link.call("a", .object([:]))) == "好了")
        link.close()
    }
}
