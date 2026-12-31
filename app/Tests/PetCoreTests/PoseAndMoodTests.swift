import Foundation
import ImageIO
import Testing
@testable import PetCore

@Suite struct PoseAndMoodTests {
    private static let poses = URL(filePath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appending(path: "Assets/Characters")

    /// 少一张图或尺寸不一致，桌宠换姿势时就会消失或跳动
    @Test(arguments: ["claude", "chatgpt", "deepseek"])
    func everyPoseHasTransparentImageOfSameSize(character: String) throws {
        let sizes = try PetPose.allCases.map { pose -> [Int] in
            let url = Self.poses.appending(path: "\(character)/\(pose.rawValue).webp")
            let source = try #require(CGImageSourceCreateWithURL(url as CFURL, nil), "缺少 \(pose.rawValue).webp")
            let image = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil))
            #expect([.last, .premultipliedLast, .first, .premultipliedFirst].contains(image.alphaInfo))
            return [image.width, image.height, pose.isPeeking ? 1 : 0]
        }
        // 站姿一套、探头一套，各自统一
        #expect(Set(sizes).count == 2)
    }

    @Test func everyPoseIsUsed() {
        let used = PetMood.allCases.flatMap { mood in
            (0..<240).flatMap { [PoseBook.pose(mood: mood, tick: $0), PoseBook.dockedPose(mood: mood, tick: $0)] }
        }
        #expect(Set(used) == Set(PetPose.allCases))
    }

    @Test func hidesOnlyAfterAQuietWhile() {
        let start = Date(timeIntervalSince1970: 0)
        func after(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }
        let quiet = DockState().observing(mood: .idle, isEngaged: false, now: start)
        #expect(!quiet.isDocked(at: after(14)) && quiet.isDocked(at: after(15)))
        let working = quiet.observing(mood: .working, isEngaged: false, now: after(20))
        #expect(working.isDocked(at: after(20)))
        #expect(!working.observing(mood: .waiting, isEngaged: false, now: after(21)).isDocked(at: after(60)))
        // 生气时要站着等你哄，躲起来就摸不到了
        #expect(!working.observing(mood: .sulking, isEngaged: false, now: after(21)).isDocked(at: after(60)))
        #expect(!working.observing(mood: .idle, isEngaged: true, now: after(21)).isDocked(at: after(60)))
    }

    /// 屏幕宽 0...1000，她宽 200
    @Test func droppingAtAnEdgeHidesHer() {
        func edge(_ x: Double, pointer: Double) -> DockEdge? { DockEdge.reached(pet: x...(x + 200), pointer: pointer, screen: 0...1000) }
        #expect(edge(400, pointer: 500) == nil)
        // 贴着边站、只蹭出去一点，不算
        #expect(edge(800, pointer: 900) == nil && edge(840, pointer: 900) == nil && edge(-40, pointer: 100) == nil)
        #expect(edge(850, pointer: 950) == .right && edge(-50, pointer: 50) == .left)
        // 抓着她的一侧拖到头
        #expect(edge(810, pointer: 999) == .right && edge(-10, pointer: 0) == .left)
    }

    @Test func tuckedByHandStaysHidden() {
        let start = Date(timeIntervalSince1970: 0)
        func after(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }
        let tucked = DockState.tucked(at: .left)
        #expect(tucked.isDocked(at: start) && tucked.edge == .left)
        // 等你确认、任务跑完都不自己走出来，除非有话说
        #expect(tucked.observing(mood: .waiting, isEngaged: false, now: start).isDocked(at: start))
        let out = tucked.observing(mood: .waiting, isEngaged: true, now: start)
        #expect(!out.isDocked(at: after(60)) && out.edge == .left)
        let back = out.observing(mood: .idle, isEngaged: false, now: after(10))
        #expect(!back.isDocked(at: after(12)) && back.isDocked(at: after(13)))
        // 生气时你把她塞过去照样躲，自己不会主动躲
        for mood in [PetMood.angry, .sulking] {
            #expect(tucked.observing(mood: mood, isEngaged: false, now: start).isDocked(at: start))
            #expect(!DockState().observing(mood: mood, isEngaged: false, now: start).isDocked(at: after(60)))
        }
    }

    @Test func moodPriority() {
        var input = MoodInput()
        #expect(MoodResolver.resolve(input) == .idle)
        input.userIdleSeconds = 301
        #expect(MoodResolver.resolve(input) == .sleeping)
        input.someoneWorking = true
        #expect(MoodResolver.resolve(input) == .working)
        input.isCaring = true
        #expect(MoodResolver.resolve(input) == .caring)
        input.isCelebrating = true
        #expect(MoodResolver.resolve(input) == .celebrating)
        input.someoneWaiting = true
        #expect(MoodResolver.resolve(input) == .waiting)
        input.isThinking = true
        #expect(MoodResolver.resolve(input) == .thinking)
        input.isDragged = true
        #expect(MoodResolver.resolve(input) == .dragged)
    }
}
