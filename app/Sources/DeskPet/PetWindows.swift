import AppKit
import PetCore
import SwiftUI

/// 不抢焦点、浮在所有桌面和全屏 App 之上的透明面板。
final class FloatingPanel: NSPanel {
    init() {
        super.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        animationBehavior = .none
    }

    /// 按了 ⌘W；没有关闭按钮的窗口系统不会自己关
    var onClose: (() -> Void)?

    override var canBecomeKey: Bool { true }
    override func performClose(_ sender: Any?) { onClose?() }
    /// 没有关闭按钮的窗口，系统会把「关闭窗口」这一项禁用
    override func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(performClose(_:)) ? onClose != nil : super.validateMenuItem(item)
    }
}

/// 两个窗口：人物一个，气泡一个；气泡跟着人物走。
@MainActor
final class PetWindows: NSObject {
    private static let positionKey = "petOrigin"
    private static let edgeKey = "petEdge"

    private let controller: PetController
    private let petPanel = FloatingPanel()
    private let bubblePanel = FloatingPanel()
    let sprite: PetSpriteView
    private var art: PetArt
    private let festivalShow = FestivalShow()
    private let menu: PetMenu
    private let anchor = BubbleAnchor()
    private var shownBubble: BubbleMode = .hidden
    /// 她站着时的位置；躲到边上再出来会回到这里
    private var home = NSPoint.zero

    init(controller: PetController, art: PetArt) {
        self.controller = controller
        self.art = art
        sprite = PetSpriteView(art: art)
        menu = PetMenu(controller: controller)
        super.init()
        petPanel.contentView = sprite
        sprite.onClick = { controller.toggleChat() }
        sprite.onPetted = { controller.petted() }
        sprite.onShaken = { controller.shaken() }
        sprite.onMoved = { [weak self] in self?.placeBubble() }
        sprite.onHover = { controller.hoverChanged($0) }
        sprite.onDrag = { [weak self] dragging in
            guard let self else { return }
            let edge = dragging ? nil : droppedEdge()
            controller.dragChanged(dragging)
            if dragging { resizePet() } else { settle(at: edge) }
            sprite.show(controller.look)
        }
        sprite.onDropped = { controller.take($0) }
        controller.onLookChanged = { [weak self] in self?.dress(as: $0, outfit: $1) }
        controller.onFestival = { [weak self] in self?.celebrate($0) }
        bubblePanel.onClose = { controller.closeBubble() }
        sprite.makeMenu = { [menu] in menu.build() }
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged),
                                               name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    func show() {
        resizePet()
        petPanel.setFrameOrigin(savedOrigin() ?? defaultOrigin())
        settle(at: UserDefaults.standard.string(forKey: Self.edgeKey).flatMap(DockEdge.init))
        petPanel.orderFrontRegardless()
        observeFrame()
        observeBubble()
    }

    /// 换立绘；图读不出来就保持原样。
    private func dress(as pack: CharacterPack, outfit: Outfit?) {
        do {
            art = try PetArt.load(from: pack.folder, outfit: outfit)
            sprite.dress(in: art)
            placePet()
        } catch {
            Log.note("换形象失败：\(error.localizedDescription)")
        }
    }

    /// 特效在她身后放，不挡她和气泡。
    private func celebrate(_ festival: Festival) {
        // 她可能刚从边上出来，窗口还没挪回去
        placePet()
        guard festivalShow.play(festival, around: petPanel.frame, in: visibleArea(around: petPanel.frame)) != nil else { return }
        petPanel.orderFrontRegardless()
        if bubblePanel.isVisible { bubblePanel.orderFrontRegardless() }
    }

    // MARK: 跟随状态刷新

    private func observeFrame() {
        withObservationTracking { sprite.show(controller.look) } onChange: { [weak self] in
            Task { @MainActor in self?.observeFrame() }
        }
    }

    private func observeBubble() {
        withObservationTracking {
            if petSize != petPanel.frame.size, !controller.isDragged { placePet() }
            updateBubble(controller.bubble)
        } onChange: { [weak self] in
            Task { @MainActor in self?.observeBubble() }
        }
    }

    private func updateBubble(_ mode: BubbleMode) {
        guard mode != shownBubble else { return }
        shownBubble = mode
        let motion = BubbleMotion(panel: bubblePanel)
        guard mode != .hidden else {
            motion.disappear { [weak self] in
                // 淡出的工夫里又来了新气泡，就别收了
                guard let self, shownBubble == .hidden else { return }
                bubblePanel.orderOut(nil)
                bubblePanel.contentView = nil
            }
            return
        }
        let hosting = NSHostingView(rootView: BubbleRoot(mode: mode, controller: controller, anchor: anchor))
        // 必须先量内容大小再关掉自适应，反过来量出来是 0
        let size = hosting.fittingSize
        hosting.sizingOptions = []
        bubblePanel.setContentSize(size)
        bubblePanel.contentView = hosting
        placeBubble()
        if mode.isWindow { bubblePanel.makeKeyAndOrderFront(nil) } else { bubblePanel.orderFrontRegardless() }
        motion.appear(from: placement)
    }

    // MARK: 位置

    private var petSize: NSSize { PetSpriteView.size(height: CGFloat(controller.config.height), art: art, isDocked: controller.isDocked) }

    private func resizePet() {
        petPanel.setFrame(NSRect(origin: petPanel.frame.origin, size: petSize), display: true)
    }

    /// 站着时回到原位；躲着时贴住同一块屏幕的边缘，脑袋高度和站着时差不多。
    private func placePet() {
        let size = petSize
        let area = visibleArea(around: NSRect(origin: home, size: size))
        let standing = PetSpriteView.size(height: CGFloat(controller.config.height), art: art, isDocked: false)
        sprite.edge = controller.dockEdge
        let wanted = controller.isDocked
            ? NSPoint(x: controller.dockEdge == .left ? area.minX : area.maxX - size.width, y: home.y + (standing.height - size.height) * 0.7)
            : home
        petPanel.setFrame(NSRect(origin: Self.clamp(NSRect(origin: wanted, size: size), in: area), size: size), display: true)
        sprite.noticeIfPointerLeft()
        placeBubble()
    }

    private func visibleArea(around rect: NSRect) -> NSRect {
        Self.screen(near: NSPoint(x: rect.midX, y: rect.midY))?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
    }

    /// 这个点所在的屏幕；人被拖出去一大半时点在屏幕外，取最近的那块。
    private static func screen(near point: NSPoint) -> NSScreen? {
        func distance(_ frame: NSRect) -> CGFloat {
            hypot(max(frame.minX - point.x, 0, point.x - frame.maxX), max(frame.minY - point.y, 0, point.y - frame.maxY))
        }
        return NSScreen.screens.min { distance($0.frame) < distance($1.frame) }
    }

    /// 松手时她是不是被塞到了屏幕边上。两块屏幕相接的那一侧不算，那是要换屏幕。
    private func droppedEdge() -> DockEdge? {
        let (pet, pointer) = (petPanel.frame, sprite.pointer())
        guard let screen = Self.screen(near: pointer),
              let edge = DockEdge.reached(pet: pet.minX...pet.maxX, pointer: pointer.x, screen: screen.visibleFrame.minX...screen.visibleFrame.maxX) else { return nil }
        let beyond = NSPoint(x: edge == .left ? screen.frame.minX - 2 : screen.frame.maxX + 2, y: pointer.y)
        return NSScreen.screens.contains { $0.frame.contains(beyond) } ? nil : edge
    }

    private func defaultOrigin() -> NSPoint {
        let area = NSScreen.main?.visibleFrame ?? visibleArea(around: petPanel.frame)
        return NSPoint(x: area.maxX - petSize.width - 24, y: area.minY)
    }

    private func savedOrigin() -> NSPoint? {
        UserDefaults.standard.string(forKey: Self.positionKey).map(NSPointFromString)
    }

    /// 放手后拉回屏幕内并记住位置；塞到边上的马上藏好，要出来时就站在那一边。
    private func settle(at edge: DockEdge?) {
        let area = visibleArea(around: petPanel.frame)
        home = Self.clamp(petPanel.frame, in: area)
        if let edge {
            home.x = edge == .left ? area.minX : area.maxX - petPanel.frame.width
            controller.tuck(at: edge)
        }
        UserDefaults.standard.set(NSStringFromPoint(home), forKey: Self.positionKey)
        UserDefaults.standard.set(edge?.rawValue, forKey: Self.edgeKey)
        placePet()
    }

    private var placement: BubblePlacement {
        BubblePlacement(bubble: bubblePanel.frame.size, pet: petPanel.frame, area: visibleArea(around: petPanel.frame), margin: Theme.shadowMargin)
    }

    private func placeBubble() {
        let spot = placement
        anchor.move(to: spot)
        bubblePanel.setFrameOrigin(spot.origin)
    }

    private static func clamp(_ rect: NSRect, in area: NSRect) -> NSPoint {
        NSPoint(x: max(area.minX, min(rect.minX, area.maxX - rect.width)),
                y: max(area.minY, min(rect.minY, area.maxY - rect.height)))
    }

    /// 拔掉外接屏时临时挪到看得见的地方，不改记住的位置，接回来还在原处。
    @objc private func screensChanged() { placePet() }
}
