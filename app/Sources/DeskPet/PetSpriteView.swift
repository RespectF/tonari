import AppKit
import PetCore

struct PetLook: Equatable {
    let mood: PetMood
    let pose: PetPose
    var isDocked: Bool { pose.isPeeking }
}

/// 显示立绘并处理鼠标：点一下聊天，按住拖动，来回抚摸，右键菜单。
@MainActor
final class PetSpriteView: NSView {
    /// 头顶留给跳动和小图标的空间，占立绘高度的比例
    static let headroom: CGFloat = 0.12
    private static let dragThreshold: CGFloat = 4
    private static let strokeDistance: CGFloat = 260
    private static let strokeWindow: TimeInterval = 1.2
    private static let motionKey = "motion"
    /// 躲在边上时的高度（占站立身高），以及平时藏进去、鼠标靠近时探出来的比例
    private static let dockedHeight: CGFloat = 0.56
    private static let tuckedIn: CGFloat = 0.04
    /// 鼠标离她这么近就算碰到了，免得在发丝缝里来回变
    private static let touchMargin: CGFloat = 3

    var onClick: (() -> Void)?
    var onDrag: ((Bool) -> Void)?
    var onMoved: (() -> Void)?
    var onPetted: (() -> Void)?
    var onShaken: (() -> Void)?
    var onHover: ((Bool) -> Void)?
    var makeMenu: (() -> NSMenu)?
    var onDropped: (([DroppedItem]) -> Void)?

    private var art: PetArt
    private let figure = CALayer()
    private let badge = CALayer()
    private var look: PetLook?
    private var isHovered = false
    private var isHand = false
    /// 躲在哪一边；立绘都是朝右边躲的，左边用镜像
    var edge = DockEdge.right

    private var grabOffset = NSPoint.zero
    private var pressedAt = NSPoint.zero
    private var isDragging = false
    private var shake = ShakeMeter()
    /// 鼠标在屏幕上的位置；自检时换成假的，不动真鼠标
    var pointer: () -> NSPoint = { NSEvent.mouseLocation }
    private var strokeStart = Date.distantPast
    private var strokeLength: CGFloat = 0

    init(art: PetArt) {
        self.art = art
        super.init(frame: .zero)
        layer = CALayer()
        wantsLayer = true
        figure.minificationFilter = .trilinear
        figure.contentsGravity = .resizeAspect
        // 浅色光边，深色桌面上图标也看得清
        badge.shadowColor = .white
        badge.shadowOpacity = 1
        badge.shadowRadius = 1.5
        badge.shadowOffset = .zero
        badge.contentsGravity = .resizeAspect
        layer?.addSublayer(figure)
        layer?.addSublayer(badge)
        registerForDraggedTypes(DroppedItem.types)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("不从 nib 创建") }

    static func size(height: CGFloat, art: PetArt, isDocked: Bool) -> NSSize {
        if isDocked {
            let docked = (height * dockedHeight).rounded()
            return NSSize(width: (docked * art.peekAspectRatio).rounded(), height: docked)
        }
        return NSSize(width: (height * art.aspectRatio).rounded(), height: (height * (1 + headroom)).rounded())
    }

    private var figureHeight: CGFloat { bounds.height / (1 + Self.headroom) }

    // MARK: 画面

    func dress(in next: PetArt) {
        art = next
        guard let current = look else { return }
        look = nil
        show(current)
    }

    func show(_ next: PetLook) {
        guard next != look else { return }
        let hasMoved = next.isDocked != (look?.isDocked ?? false)
        let isNewMood = next.mood != look?.mood || hasMoved
        look = next
        withoutImplicitAnimation {
            if isNewMood {
                let fade = CATransition()
                fade.duration = 0.15
                figure.add(fade, forKey: kCATransition)
            }
            figure.contents = art.images[next.pose]
            if isNewMood { arrange() }
        }
        if hasMoved { slideIn() }
    }

    /// 从屏幕外往里是正方向还是负方向
    private var inward: CGFloat { edge == .right ? -1 : 1 }

    /// 躲进去和走出来都从那一侧的屏幕外滑进画面。
    private func slideIn() {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        let slide = CABasicAnimation(keyPath: "position.x")
        slide.fromValue = figure.position.x - inward * bounds.width
        slide.duration = 0.35
        slide.timingFunction = CAMediaTimingFunction(name: .easeOut)
        figure.add(slide, forKey: "slide")
    }

    override func layout() {
        super.layout()
        withoutImplicitAnimation(arrange)
    }

    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        withoutImplicitAnimation(arrange)
    }

    /// 尺寸或状态变化后，重新摆放图层并换上对应的动作。
    private func arrange() {
        guard let look, bounds.width > 0 else { return }
        if look.isDocked { arrangeDocked(look.mood) } else { arrangeStanding(look.mood) }
    }

    private func arrangeDocked(_ mood: PetMood) {
        figure.anchorPoint = CGPoint(x: 0.5, y: 0.5)
        figure.bounds = bounds
        figure.position = CGPoint(x: dockedX, y: bounds.midY)
        figure.transform = edge == .left ? CATransform3DMakeScale(-1, 1, 1) : CATransform3DIdentity
        animate(figure, PetMotion.peeking(isAsleep: mood == .sleeping, outward: inward * bounds.width))
        // 边上地方小，只在睡着和等你确认时冒图标，干活靠眼镜区分
        let mark = mood == .sleeping || mood == .waiting ? PetMotion.badge(for: mood) : nil
        placeBadge(mark, side: bounds.height * 0.2, at: CGPoint(x: bounds.midX + inward * bounds.width * 0.36, y: bounds.height * 0.86))
    }

    private var dockedX: CGFloat { bounds.midX - (isHovered ? 0 : inward * bounds.width * Self.tuckedIn) }

    private func arrangeStanding(_ mood: PetMood) {
        let height = figureHeight
        let anchor = PetMotion.anchor(for: mood)
        figure.transform = CATransform3DIdentity
        figure.anchorPoint = anchor
        figure.bounds = CGRect(x: 0, y: 0, width: bounds.width, height: height)
        figure.position = CGPoint(x: bounds.width * anchor.x, y: height * anchor.y)

        animate(figure, PetMotion.body(for: mood, height: height))
        let side = height * 0.13
        placeBadge(PetMotion.badge(for: mood), side: side, at: CGPoint(x: bounds.width - side * 0.75, y: height * 0.98))
    }

    private func animate(_ target: CALayer, _ motion: CAAnimation) {
        target.removeAnimation(forKey: Self.motionKey)
        if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { target.add(motion, forKey: Self.motionKey) }
    }

    private func placeBadge(_ mark: PetMotion.Badge?, side: CGFloat, at position: CGPoint) {
        badge.removeAnimation(forKey: Self.motionKey)
        guard let mark else {
            badge.contents = nil
            return
        }
        let scale = window?.backingScaleFactor ?? 2
        badge.contentsScale = scale
        badge.contents = symbolImage(mark, side: side)?.layerContents(forContentsScale: scale)
        badge.bounds = CGRect(x: 0, y: 0, width: side, height: side)
        badge.position = position
        animate(badge, PetMotion.badgeFloat(height: figureHeight))
    }

    private func symbolImage(_ mark: PetMotion.Badge, side: CGFloat) -> NSImage? {
        guard !mark.isEmoji else {
            return NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
                (mark.symbol as NSString).draw(in: rect, withAttributes: [.font: NSFont.systemFont(ofSize: side * 0.78)])
                return true
            }
        }
        let style = NSImage.SymbolConfiguration(pointSize: side * 0.8, weight: .bold)
            .applying(NSImage.SymbolConfiguration(paletteColors: [mark.symbol.contains("bubble") ? .white : mark.color, mark.color]))
        return NSImage(systemSymbolName: mark.symbol, accessibilityDescription: nil)?.withSymbolConfiguration(style)
    }

    private func withoutImplicitAnimation(_ change: () -> Void) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        change()
        CATransaction.commit()
    }

    // MARK: 鼠标

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
    }

    override func mouseEntered(with event: NSEvent) {
        hover(true)
        point(at: event.locationInWindow)
    }

    override func mouseExited(with event: NSEvent) {
        hover(false)
        point(at: nil)
    }

    /// 窗口挪走或变小后，系统不一定会通知鼠标已经离开，自己核对一次。
    func noticeIfPointerLeft() {
        guard isHovered, let window, !window.frame.contains(pointer()) else { return }
        hover(false)
        isHand = false
    }

    /// 碰到她就换成手形；透明的地方点下去会落到后面的窗口，不换。
    private func point(at location: NSPoint?) {
        let isOnHer = location.map { touches(convert($0, from: nil)) } ?? false
        if isOnHer { NSCursor.pointingHand.set() } else if isHand { NSCursor.arrow.set() }
        isHand = isOnHer
    }

    func touches(_ point: NSPoint) -> Bool {
        guard let image = look.flatMap({ art.images[$0.pose] }), figure.frame.width > 0 else { return false }
        let frame = figure.frame
        let x = (point.x - frame.minX) / frame.width, y = (point.y - frame.minY) / frame.height
        let isMirrored = look?.isDocked == true && edge == .left
        return PetArt.isSolid(image, at: CGPoint(x: isMirrored ? 1 - x : x, y: y), margin: Self.touchMargin / frame.height)
    }

    /// 躲着时鼠标靠近就多探出来一点。
    private func hover(_ isInside: Bool) {
        isHovered = isInside
        onHover?(isInside)
        guard look?.isDocked == true else { return }
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.2)
        figure.position.x = dockedX
        CATransaction.commit()
    }

    override func mouseMoved(with event: NSEvent) {
        point(at: event.locationInWindow)
        // 躲在边上时不算抚摸，免得你拖滚动条时把她叫出来
        guard look?.isDocked != true else { return }
        if Date().timeIntervalSince(strokeStart) > Self.strokeWindow { (strokeStart, strokeLength) = (Date(), 0) }
        strokeLength += hypot(event.deltaX, event.deltaY)
        guard strokeLength > Self.strokeDistance else { return }
        (strokeStart, strokeLength) = (.distantPast, 0)
        onPetted?()
    }

    override func mouseDown(with event: NSEvent) {
        guard let window else { return }
        pressedAt = pointer()
        grabOffset = NSPoint(x: pressedAt.x - window.frame.minX, y: pressedAt.y - window.frame.minY)
        isDragging = false
    }

    override func mouseDragged(with event: NSEvent) {
        let mouse = pointer()
        if !isDragging, hypot(mouse.x - pressedAt.x, mouse.y - pressedAt.y) > Self.dragThreshold {
            isDragging = true
            shake = ShakeMeter()
            let wasDocked = look?.isDocked == true
            onDrag?(true)
            // 从边上拎出来后窗口变大了，让鼠标落在她头上
            if wasDocked, let frame = window?.frame { grabOffset = NSPoint(x: frame.width / 2, y: frame.height * 0.7) }
        }
        guard isDragging else { return }
        window?.setFrameOrigin(NSPoint(x: mouse.x - grabOffset.x, y: mouse.y - grabOffset.y))
        onMoved?()
        shake = shake.moved(to: mouse.x, mouse.y, at: Date())
        if shake.isShaken { onShaken?() }
    }

    override func mouseUp(with event: NSEvent) {
        guard isDragging else {
            onClick?()
            return
        }
        isDragging = false
        onDrag?(false)
    }

    override func menu(for event: NSEvent) -> NSMenu? { makeMenu?() }

    // MARK: 拖文件给她

    /// 躲着时先探出来一点，让你知道她接得住
    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        hover(true)
        return .copy
    }

    override func draggingExited(_ sender: (any NSDraggingInfo)?) { hover(false) }
    override func draggingEnded(_ sender: any NSDraggingInfo) { hover(false) }

    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool { receive(sender.draggingPasteboard) }

    func receive(_ board: NSPasteboard) -> Bool {
        let items = DroppedItem.from(board)
        if !items.isEmpty { onDropped?(items) }
        return !items.isEmpty
    }

    // MARK: 旁白

    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityLabel() -> String? { L("桌宠，点按聊天") }
    override func accessibilityPerformPress() -> Bool {
        onClick?()
        return true
    }
}
