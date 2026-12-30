public enum PetMood: String, CaseIterable, Sendable {
    case idle, working, waiting, celebrating, thinking, talking, sleeping, petted, dragged, caring
    case dizzy, angry, sulking, writing
}

/// 决定她此刻状态的全部输入。
public struct MoodInput: Equatable, Sendable {
    public var isDragged = false
    public var isPetted = false
    public var isTalking = false
    public var isThinking = false
    public var isCelebrating = false
    /// 正在提醒你休息
    public var isCaring = false
    public var someoneWaiting = false
    public var someoneWorking = false
    /// 被晃晕后的脾气
    public var temper = Temper.Phase.calm
    /// 正在写日记，或者你在翻她的日记
    public var isWriting = false
    public var userIdleSeconds: Double = 0

    public init() {}
}

public enum MoodResolver {
    public static let sleepAfterSeconds: Double = 300

    /// 优先级：你正在和它互动 > 需要你处理 > 赌气 > 后台在干活 > 睡觉或发呆。
    public static func resolve(_ input: MoodInput) -> PetMood {
        if input.temper == .dizzy { return .dizzy }
        if input.isDragged { return .dragged }
        if input.isPetted { return .petted }
        let grudge: PetMood? = switch input.temper {
        case .angry: .angry
        case .softening: .sulking
        case .calm, .dizzy: nil
        }
        // 赌气时说话也板着脸
        if input.isTalking { return grudge ?? .talking }
        if input.isThinking { return .thinking }
        if input.someoneWaiting { return .waiting }
        if let grudge { return grudge }
        if input.isCelebrating { return .celebrating }
        if input.isCaring { return .caring }
        if input.isWriting { return .writing }
        if input.someoneWorking { return .working }
        return input.userIdleSeconds >= sleepAfterSeconds ? .sleeping : .idle
    }
}
