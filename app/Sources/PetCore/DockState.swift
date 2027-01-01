import Foundation

public enum DockEdge: String, Sendable {
    case left, right

    /// 拖出屏幕这么大一部分，就算要把她藏起来
    static let enoughOutside = 0.25

    /// 松手时该藏到哪一边；只看横向，没拖到边上返回 nil。
    /// `pointer` 单独算一条：抓着她的一侧拖到头时，身子露在外面的部分可能不够多。
    public static func reached(pet: ClosedRange<Double>, pointer: Double, screen: ClosedRange<Double>) -> DockEdge? {
        let enough = (pet.upperBound - pet.lowerBound) * enoughOutside
        if pointer <= screen.lowerBound + 1 || screen.lowerBound - pet.lowerBound >= enough { return .left }
        if pointer >= screen.upperBound - 2 || pet.upperBound - screen.upperBound >= enough { return .right }
        return nil
    }
}

/// 什么时候躲到屏幕边上：没有要你处理的事，并且安静了一小会儿；或者被你亲手塞到边上。
public struct DockState: Equatable, Sendable {
    static let delaySeconds: Double = 15
    /// 你亲手藏的，出来办完事很快就回去
    static let tuckedDelaySeconds: Double = 3
    /// 只有这些状态可以躲着；要你确认、跑完庆祝、提醒、聊天时都得站出来，生气时也不会自己躲开
    static let restfulMoods: Set<PetMood> = [.idle, .working, .sleeping, .writing]
    /// 你亲手藏的就尽量不出来：有话说时冒个泡，说完接着藏；生着气也藏，闭着眼不理你
    static let tuckedMoods: Set<PetMood> = restfulMoods.union([.waiting, .celebrating, .caring, .angry, .sulking])

    /// 你把她塞到了哪一边；自己躲的是 nil
    public let edge: DockEdge?
    private let quietSince: Date?

    public init() { self.init(edge: nil, quietSince: nil) }
    private init(edge: DockEdge?, quietSince: Date?) { (self.edge, self.quietSince) = (edge, quietSince) }

    /// 塞进去立刻就藏，不用等。
    public static func tucked(at edge: DockEdge) -> DockState { DockState(edge: edge, quietSince: .distantPast) }

    /// 出来一下；你塞过的那一边还记着。
    public func cameOut() -> DockState { DockState(edge: edge, quietSince: nil) }

    /// `isEngaged`：你正开着气泡、把鼠标放在她身上，或关掉了自动躲藏。
    public func observing(mood: PetMood, isEngaged: Bool, now: Date) -> DockState {
        let allowed = edge == nil ? Self.restfulMoods : Self.tuckedMoods
        guard allowed.contains(mood), !isEngaged else { return cameOut() }
        return DockState(edge: edge, quietSince: quietSince ?? now)
    }

    public func isDocked(at now: Date) -> Bool {
        quietSince.map { now.timeIntervalSince($0) >= (edge == nil ? Self.delaySeconds : Self.tuckedDelaySeconds) } ?? false
    }
}
