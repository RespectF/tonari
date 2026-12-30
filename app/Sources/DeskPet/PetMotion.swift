import AppKit
import PetCore
import QuartzCore

/// 各状态的平滑动作和头顶小图标。
@MainActor
enum PetMotion {
    struct Badge {
        let symbol: String
        let color: NSColor
        /// 系统图标里没有的，直接用 emoji
        var isEmoji = false
    }

    static func badge(for mood: PetMood) -> Badge? {
        switch mood {
        case .waiting: Badge(symbol: "exclamationmark.bubble.fill", color: Theme.accentColor)
        case .thinking: Badge(symbol: "ellipsis.bubble.fill", color: Theme.accentColor)
        case .petted: Badge(symbol: "heart.fill", color: Theme.heartColor)
        case .sleeping: Badge(symbol: "zzz", color: Theme.sleepColor)
        case .celebrating: Badge(symbol: "sparkles", color: Theme.sparkColor)
        case .angry: Badge(symbol: "💢", color: Theme.accentColor, isEmoji: true)
        case .idle, .working, .talking, .dragged, .caring, .dizzy, .sulking, .writing: nil
        }
    }

    /// 拎起来时绕头顶摆，其余时候以脚底为支点。
    static func anchor(for mood: PetMood) -> CGPoint {
        mood == .dragged ? CGPoint(x: 0.5, y: 0.95) : CGPoint(x: 0.5, y: 0)
    }

    /// 探头时往外轻轻晃，睡着时更慢；`outward` 是往屏幕里探的方向和幅度。
    static func peeking(isAsleep: Bool, outward: CGFloat) -> CAAnimation {
        loop("transform.translation.x", [0, 0.03, 0].map { $0 * outward }, seconds: isAsleep ? 5 : 3.6)
    }

    static func body(for mood: PetMood, height: CGFloat) -> CAAnimation {
        switch mood {
        case .idle, .talking, .thinking, .caring, .working, .sulking, .writing: breathe(to: 1.012, seconds: 1.9)
        case .sleeping: breathe(to: 1.02, seconds: 2.8)
        case .waiting: loop("transform.translation.y", [0, 0.05, 0, 0.03, 0, 0, 0].map { $0 * height }, seconds: 1.5)
        case .celebrating: loop("transform.translation.y", [0, 0.08, 0].map { $0 * height }, seconds: 0.6)
        case .petted: loop("transform.rotation.z", [0, 0.025, 0, -0.025, 0], seconds: 1.6)
        case .dizzy: loop("transform.rotation.z", [0, 0.07, 0, -0.07, 0], seconds: 1.4)
        // 气鼓鼓地喘
        case .angry: breathe(to: 1.025, seconds: 0.6)
        case .dragged: loop("transform.rotation.z", [0, 0.09, 0, -0.09, 0], seconds: 1.1)
        }
    }

    static func badgeFloat(height: CGFloat) -> CAAnimation {
        loop("transform.translation.y", [0, 0.02, 0].map { $0 * height }, seconds: 1.4)
    }

    private static func breathe(to scale: CGFloat, seconds: Double) -> CAAnimation {
        loop("transform.scale.y", [1, scale, 1], seconds: seconds * 2)
    }

    private static func loop(_ keyPath: String, _ values: [CGFloat], seconds: Double) -> CAAnimation {
        let animation = CAKeyframeAnimation(keyPath: keyPath)
        animation.values = values
        animation.duration = seconds
        animation.repeatCount = .infinity
        animation.calculationMode = .cubic
        // 常驻桌面，限到 24 帧左右省电，肉眼仍然平滑
        animation.preferredFrameRateRange = CAFrameRateRange(minimum: 12, maximum: 30, preferred: 24)
        return animation
    }
}
