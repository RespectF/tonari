/// 立绘的全部姿势，名字对应 `Assets/Characters/<角色>/<名字>.webp`。
public enum PetPose: String, CaseIterable, Sendable {
    case stand, blink, talk, think
    case type, typePause = "type-pause"
    case wave, cheer, sleep, shy, lifted, tea
    case dizzy, angry, sulk, write
    // 扒着屏幕右边缘探头，画幅和站姿不同
    case peek, peekBlink = "peek-blink", peekSleep = "peek-sleep", peekWork = "peek-work"

    public var isPeeking: Bool { [.peek, .peekBlink, .peekSleep, .peekWork].contains(self) }
}

/// 每个状态在每个时刻用哪张立绘；呼吸、跳动这些平滑动作由界面层负责。
public enum PoseBook {
    public static let ticksPerSecond = 8
    private static let blinkEvery = 34

    public static func dockedPose(mood: PetMood, tick: Int) -> PetPose {
        switch mood {
        case .sleeping: .peekSleep
        case .working, .writing: .peekWork
        // 闭着眼不看你
        case .angry, .sulking: .peekBlink
        default: isBlinking(tick) ? .peekBlink : .peek
        }
    }

    public static func pose(mood: PetMood, tick: Int) -> PetPose {
        switch mood {
        case .idle:
            return isBlinking(tick) ? .blink : .stand
        case .talking:
            if isBlinking(tick) { return .blink }
            return (tick / 2) % 2 == 0 ? .talk : .stand
        case .working:
            return tick % 40 < 34 ? .type : .typePause
        case .waiting: return .wave
        case .thinking: return .think
        case .celebrating: return .cheer
        case .sleeping: return .sleep
        case .petted: return .shy
        case .dragged: return .lifted
        case .caring: return .tea
        case .dizzy: return .dizzy
        case .angry: return .angry
        case .sulking: return .sulk
        case .writing: return .write
        }
    }

    private static func isBlinking(_ tick: Int) -> Bool { tick % blinkEvery == blinkEvery - 1 }
}
