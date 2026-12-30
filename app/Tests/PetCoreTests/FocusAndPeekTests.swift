import CoreGraphics
import Foundation
import Testing
@testable import PetCore

@Suite struct FocusAndPeekTests {
    private let start = Date(timeIntervalSince1970: 1_000_000)

    /// 每秒喂一次，模拟真实调用
    private func watch(_ focus: AppFocus, _ app: String?, from: Int, to: Int, idle: Double = 0) -> AppFocus {
        (from..<to).reduce(focus) { $0.observing(app, now: start.addingTimeInterval(Double($1)), idleSeconds: idle) }
    }

    @Test func quickDetourKeepsCounting() {
        let feishu = watch(AppFocus(), "飞书", from: 0, to: 600)
        let detour = watch(feishu, "访达", from: 600, to: 660)
        let back = watch(detour, "飞书", from: 660, to: 721)
        #expect(back.line(at: start.addingTimeInterval(720)) == "对方正在用「飞书」，已经 12 分钟")
    }

    @Test func longDetourStartsOver() {
        let feishu = watch(AppFocus(), "飞书", from: 0, to: 600)
        let detour = watch(feishu, "Xcode", from: 600, to: 900)
        let back = watch(detour, "飞书", from: 900, to: 930)
        #expect(back.line(at: start.addingTimeInterval(930)) == "对方正在用「飞书」")
    }

    @Test func leavingOrSleepingResets() {
        let feishu = watch(AppFocus(), "飞书", from: 0, to: 600)
        #expect(watch(feishu, "飞书", from: 600, to: 601, idle: 301).app == nil)
        let woke = feishu.observing("飞书", now: start.addingTimeInterval(9_000), idleSeconds: 0)
        #expect(woke.minutes(at: start.addingTimeInterval(9_000)) == 0)
        #expect(watch(feishu, nil, from: 600, to: 601).line(at: start) == nil)
    }

    @Test func picksFrontNormalWindowOfTheApp() {
        let big = CGRect(x: 0, y: 0, width: 800, height: 600)
        let windows = [
            ScreenWindow(id: 1, ownerPID: 9, layer: 3, frame: big),
            ScreenWindow(id: 2, ownerPID: 7, layer: 0, frame: CGRect(x: 0, y: 0, width: 800, height: 30)),
            ScreenWindow(id: 3, ownerPID: 7, layer: 0, frame: big),
            ScreenWindow(id: 4, ownerPID: 7, layer: 0, frame: big),
        ]
        #expect(PeekTarget.frontWindow(of: 7, in: windows)?.id == 3)
        #expect(PeekTarget.frontWindow(of: 9, in: windows) == nil)
    }

    @Test func screenshotIsShrunkButNeverEnlarged() {
        #expect(PeekTarget.pixelSize(points: CGSize(width: 1920, height: 1080), scale: 2) == CGSize(width: 2000, height: 1125))
        #expect(PeekTarget.pixelSize(points: CGSize(width: 400, height: 300), scale: 2) == CGSize(width: 800, height: 600))
    }
}
