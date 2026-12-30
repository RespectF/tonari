import AppKit
import PetCore
import QuartzCore

/// 气泡窗口的出现和收起：从她那边轻轻弹出来，收的时候淡掉。
@MainActor
struct BubbleMotion {
    private static let (showing, hiding): (TimeInterval, TimeInterval) = (0.16, 0.14)
    private static let startScale: CGFloat = 0.92

    let panel: NSPanel

    private var isStill: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    func appear(from spot: BubblePlacement) {
        panel.ignoresMouseEvents = false
        guard !isStill else {
            panel.alphaValue = 1
            return
        }
        panel.alphaValue = 0
        fade(to: 1, over: Self.showing)
        guard let layer = panel.contentView?.layer else { return }
        let size = panel.frame.size
        let root = switch spot.side {
        case .above: CGPoint(x: size.width / 2 + spot.tail, y: 0)
        case .below: CGPoint(x: size.width / 2 + spot.tail, y: size.height)
        case .left: CGPoint(x: size.width, y: size.height * 0.3)
        case .right: CGPoint(x: 0, y: size.height * 0.3)
        }
        let pop = CASpringAnimation(keyPath: "transform")
        pop.fromValue = Self.scaled(Self.startScale, around: CGPoint(x: root.x, y: layer.isGeometryFlipped ? size.height - root.y : root.y))
        pop.toValue = CATransform3DIdentity
        (pop.damping, pop.stiffness, pop.mass) = (20, 320, 0.8)
        pop.duration = pop.settlingDuration
        layer.add(pop, forKey: "pop")
    }

    /// 收起；`then` 在完全看不见之后才跑。
    func disappear(then finish: @escaping @MainActor () -> Void) {
        // 正在消失的气泡不该再接住点击
        panel.ignoresMouseEvents = true
        guard !isStill else { return finish() }
        fade(to: 0, over: Self.hiding, then: finish)
    }

    private func fade(to alpha: CGFloat, over duration: TimeInterval, then finish: (@MainActor () -> Void)? = nil) {
        NSAnimationContext.runAnimationGroup { context in
            context.duration = duration
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().alphaValue = alpha
        } completionHandler: { MainActor.assumeIsolated { finish?() } }
    }

    private static func scaled(_ scale: CGFloat, around root: CGPoint) -> CATransform3D {
        CATransform3DTranslate(CATransform3DScale(CATransform3DMakeTranslation(root.x, root.y, 0), scale, scale, 1), -root.x, -root.y, 0)
    }
}
