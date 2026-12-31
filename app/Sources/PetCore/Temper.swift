import Foundation

/// 被晃晕后的小脾气：先晕，再生气，要哄几下才好；放着不管，过一阵自己消气。
public struct Temper: Equatable, Sendable {
    public enum Phase: Sendable { case calm, dizzy, angry, softening }
    /// 哄一下之后她的反应
    public enum Reaction: Sendable { case stillAngry, softening, forgiven }

    static let dizzySeconds: Double = 2.5
    static let coolsAfterSeconds: Double = 300
    static let strokesToForgive = 3
    /// 两次抚摸至少隔这么久才算数，免得一划就哄好
    static let strokeGap: Double = 1

    private let shakenAt: Date?
    private let strokes: Int
    private let lastStrokeAt: Date?

    public init() { self.init(shakenAt: nil, strokes: 0, lastStrokeAt: nil) }
    private init(shakenAt: Date?, strokes: Int, lastStrokeAt: Date?) {
        self.shakenAt = shakenAt
        self.strokes = strokes
        self.lastStrokeAt = lastStrokeAt
    }

    public func phase(at now: Date) -> Phase {
        guard let shakenAt else { return .calm }
        let elapsed = now.timeIntervalSince(shakenAt)
        if elapsed < Self.dizzySeconds { return .dizzy }
        if elapsed >= Self.coolsAfterSeconds { return .calm }
        return strokes >= Self.strokesToForgive - 1 ? .softening : .angry
    }

    /// 又被晃了，之前哄的不算。
    public func shaken(at now: Date) -> Temper { Temper(shakenAt: now, strokes: 0, lastStrokeAt: nil) }

    /// 还在晕、没生气，或者摸得太急时没有反应。
    public func soothed(at now: Date) -> (temper: Temper, reaction: Reaction?) {
        guard [.angry, .softening].contains(phase(at: now)),
              lastStrokeAt.map({ now.timeIntervalSince($0) >= Self.strokeGap }) ?? true else { return (self, nil) }
        let count = strokes + 1
        guard count < Self.strokesToForgive else { return (Temper(), .forgiven) }
        return (Temper(shakenAt: shakenAt, strokes: count, lastStrokeAt: now), count == Self.strokesToForgive - 1 ? .softening : .stillAngry)
    }

    /// 好好道个歉，一句就哄好。
    public func apologized(at now: Date) -> (temper: Temper, reaction: Reaction?) {
        [.angry, .softening].contains(phase(at: now)) ? (Temper(), .forgiven) : (self, nil)
    }

    /// 不看界面用哪种语言，哪种道歉都认
    private static let apologies = [
        "对不起", "抱歉", "我错了", "别生气", "不生气", "消消气", "原谅我",
        "對不起", "我錯了", "別生氣", "不生氣", "消消氣", "原諒我",
        "sorry", "apologize", "apologise", "apologies", "my bad", "my fault", "forgive me", "don't be mad", "don't be angry",
        "ごめん", "すみません", "すいません", "申し訳", "許して", "ゆるして", "怒らないで", "悪かった",
    ]

    public static func isApology(_ text: String) -> Bool {
        let plain = text.lowercased().replacingOccurrences(of: "’", with: "'")
        return apologies.contains { plain.contains($0) }
    }

    /// 聊天时告诉她自己此刻的心情。
    public func line(at now: Date) -> String? {
        switch phase(at: now) {
        case .calm: nil
        case .dizzy: "你刚被对方拎着一通乱晃，还晕着"
        case .angry: "你刚才被对方晃晕了，正在赌气"
        case .softening: "你被晃晕后在赌气，对方哄了几下，快消气了"
        }
    }
}

/// 拎着她来回甩才算晃，正常挪位置不算。
public struct ShakeMeter: Equatable, Sendable {
    /// 每次折返至少要甩出这么远（点）
    static let swing: Double = 40
    static let window: Double = 2
    static let turnsToDizzy = 6

    private struct Axis: Equatable, Sendable {
        var turningPoint: Double?
        var direction: Double = 0
        var turns: [Date] = []

        func moved(to value: Double, at now: Date) -> Axis {
            var next = self
            next.turns = turns.filter { now.timeIntervalSince($0) < ShakeMeter.window }
            guard let turningPoint else {
                next.turningPoint = value
                return next
            }
            let travel = value - turningPoint
            if direction != 0, travel * direction >= 0 {
                next.turningPoint = value
            } else if abs(travel) >= ShakeMeter.swing {
                if direction != 0 { next.turns.append(now) }
                next.direction = travel > 0 ? 1 : -1
                next.turningPoint = value
            }
            return next
        }
    }

    private let x: Axis
    private let y: Axis

    public init() { self.init(x: Axis(), y: Axis()) }
    private init(x: Axis, y: Axis) { (self.x, self.y) = (x, y) }

    public func moved(to x: Double, _ y: Double, at now: Date) -> ShakeMeter {
        ShakeMeter(x: self.x.moved(to: x, at: now), y: self.y.moved(to: y, at: now))
    }

    public var isShaken: Bool { max(x.turns.count, y.turns.count) >= Self.turnsToDizzy }
}
