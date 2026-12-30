import CoreGraphics

/// 气泡放在她的哪一边：先头顶，再脚下；都放不下（个子高、聊天窗也高）就站到旁边，不盖住她。
public struct BubblePlacement: Equatable, Sendable {
    public enum Side: Equatable, Sendable { case above, below, left, right }

    /// 她头顶本来就留了跳动的空间，尾巴可以伸进去一点
    private static let headroom: CGFloat = 10

    public let origin: CGPoint
    public let side: Side
    /// 尾巴离气泡正中多远，正数偏右
    public let tail: CGFloat

    /// `margin` 是气泡四周留给阴影的空白，可以伸到屏幕外
    public init(bubble: CGSize, pet: CGRect, area: CGRect, margin: CGFloat) {
        let room = area.insetBy(dx: -margin, dy: -margin)
        let above = pet.maxY - margin - Self.headroom
        let below = pet.minY + margin - bubble.height
        let (left, right) = (pet.minX + margin - bubble.width, pet.maxX - margin)
        let center = pet.midX - bubble.width / 2

        let side: Side = if above + bubble.height <= room.maxY { .above }
            else if below >= room.minY { .below }
            else if left >= room.minX, pet.minX - area.minX >= area.maxX - pet.maxX { .left }
            else if right + bubble.width <= room.maxX { .right }
            else if left >= room.minX { .left }
            else { .above }

        let wanted = switch side {
        case .above: CGPoint(x: center, y: above)
        case .below: CGPoint(x: center, y: below)
        case .left: CGPoint(x: left, y: pet.minY - margin)
        case .right: CGPoint(x: right, y: pet.minY - margin)
        }
        origin = CGPoint(x: max(room.minX, min(wanted.x, room.maxX - bubble.width)),
                         y: max(room.minY, min(wanted.y, room.maxY - bubble.height)))
        self.side = side
        tail = pet.midX - (origin.x + bubble.width / 2)
    }
}
