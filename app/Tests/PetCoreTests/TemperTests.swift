import Foundation
import Testing
@testable import PetCore

@Suite struct TemperTests {
    private let start = Date(timeIntervalSince1970: 0)
    private func after(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }

    @Test func getsDizzyThenAngryThenCoolsDownAlone() {
        let temper = Temper().shaken(at: start)
        #expect(temper.phase(at: after(1)) == .dizzy)
        #expect(temper.phase(at: after(3)) == .angry)
        #expect(temper.phase(at: after(299)) == .angry && temper.phase(at: after(300)) == .calm)
        #expect(temper.line(at: after(3))?.contains("赌气") == true && Temper().line(at: start) == nil)
    }

    @Test func threeUnhurriedStrokesMakeHerForgive() {
        let angry = Temper().shaken(at: start)
        #expect(angry.soothed(at: after(1)).reaction == nil)
        let first = angry.soothed(at: after(3))
        #expect(first.reaction == .stillAngry && first.temper.phase(at: after(3)) == .angry)
        #expect(first.temper.soothed(at: after(3.5)).reaction == nil)
        let second = first.temper.soothed(at: after(5))
        #expect(second.reaction == .softening && second.temper.phase(at: after(5)) == .softening)
        let third = second.temper.soothed(at: after(7))
        #expect(third.reaction == .forgiven && third.temper.phase(at: after(7)) == .calm)
        #expect(second.temper.shaken(at: after(8)).phase(at: after(11)) == .angry)
    }

    @Test func oneApologyIsEnough() {
        let angry = Temper().shaken(at: start)
        #expect(angry.apologized(at: after(1)).reaction == nil && Temper().apologized(at: after(1)).reaction == nil)
        let step = angry.apologized(at: after(3))
        #expect(step.reaction == .forgiven && step.temper.phase(at: after(3)) == .calm)
    }

    @Test func knowsAnApology() {
        #expect(Temper.isApology("好啦对不起嘛") && Temper.isApology("别生气了"))
        #expect(!Temper.isApology("这段代码写错了"))
    }

    /// 来回甩才晕；慢慢挪、大幅拖一趟、手抖都不算
    @Test func onlyVigorousShakingCounts() {
        func meter(_ points: [(Double, Double)], every seconds: Double) -> ShakeMeter {
            points.enumerated().reduce(ShakeMeter()) { $0.moved(to: $1.element.0, $1.element.1, at: after(Double($1.offset) * seconds)) }
        }
        let zigzag = (0..<10).map { (Double($0 % 2) * 120, 0.0) }
        #expect(meter(zigzag, every: 0.2).isShaken)
        #expect(meter(zigzag.map { ($0.1, $0.0) }, every: 0.2).isShaken)
        #expect(!meter(zigzag, every: 0.6).isShaken)
        #expect(!meter((0..<60).map { (Double($0) * 20, 0) }, every: 0.02).isShaken)
        #expect(!meter((0..<60).map { (Double($0 % 2) * 20, 0) }, every: 0.02).isShaken)
    }

    @Test func grudgeShowsUnlessYouNeedHer() {
        var input = MoodInput()
        input.temper = .angry
        input.someoneWorking = true
        #expect(MoodResolver.resolve(input) == .angry)
        input.isTalking = true
        #expect(MoodResolver.resolve(input) == .angry)
        input.isTalking = false
        input.someoneWaiting = true
        #expect(MoodResolver.resolve(input) == .waiting)
        input.isDragged = true
        #expect(MoodResolver.resolve(input) == .dragged)
        input.temper = .dizzy
        #expect(MoodResolver.resolve(input) == .dizzy)
    }
}
