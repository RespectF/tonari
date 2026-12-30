import AppKit
import PetCore

/// 过节时在她身边放一小会儿特效：单独一个透明窗口，不挡鼠标，放完就撤。
@MainActor
final class FestivalShow {
    static let side: CGFloat = 560

    private var panel: FloatingPanel?
    private var ending: Task<Void, Never>?

    /// `frame` 是她在屏幕上的位置，`area` 是能用的屏幕范围。返回窗口，方便把她叠在上面。
    @discardableResult
    func play(_ festival: Festival, around frame: NSRect, in area: NSRect) -> NSWindow? {
        stop()
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return nil }
        let size = NSSize(width: min(Self.side, area.width), height: min(Self.side, area.height))
        let origin = NSPoint(x: max(area.minX, min(frame.midX - size.width / 2, area.maxX - size.width)),
                             y: max(area.minY, min(frame.minY, area.maxY - size.height)))
        let scene = FestivalScene(festival.show, seed: UInt64.random(in: 0 ... .max))
        let panel = FloatingPanel()
        panel.ignoresMouseEvents = true
        panel.setFrame(NSRect(origin: origin, size: size), display: false)
        let view = FestivalView(scene: scene, frame: NSRect(origin: .zero, size: size))
        panel.contentView = view
        panel.orderFrontRegardless()
        view.start()
        self.panel = panel
        ending = Task { [weak self] in
            try? await Task.sleep(for: .seconds(scene.duration + 0.2))
            if !Task.isCancelled { self?.stop() }
        }
        return panel
    }

    func stop() {
        ending?.cancel()
        ending = nil
        (panel?.contentView as? FestivalView)?.stop()
        panel?.orderOut(nil)
        panel = nil
    }
}

/// 跟着屏幕刷新重画，画什么全由 `FestivalScene` 按时间算。
final class FestivalView: NSView {
    private let scene: FestivalScene
    private var link: CADisplayLink?
    private var startedAt: CFTimeInterval = 0
    private var time: Double = 0
    private var pictures: [String: CGImage] = [:]

    init(scene: FestivalScene, frame: NSRect) {
        self.scene = scene
        super.init(frame: frame)
        wantsLayer = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("不从 nib 创建") }

    func start() {
        startedAt = CACurrentMediaTime()
        let link = displayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    func stop() {
        link?.invalidate()
        link = nil
    }

    @objc private func tick() {
        time = CACurrentMediaTime() - startedAt
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        paint(at: time, in: context)
    }

    func paint(at time: Double, in context: CGContext) {
        let (width, height) = (bounds.width, bounds.height)
        context.setLineCap(.round)
        for streak in scene.streaks(at: time) {
            let (from, to) = (CGPoint(x: streak.from.x * width, y: streak.from.y * height), CGPoint(x: streak.to.x * width, y: streak.to.y * height))
            // 先描一层宽而淡的光晕，再描亮芯
            for (spread, alpha, saturation) in [(3.2, 0.22, 0.9), (1.0, 1.0, 0.7)] {
                context.setStrokeColor(NSColor(calibratedHue: streak.hue, saturation: saturation, brightness: 1, alpha: streak.alpha * alpha).cgColor)
                context.setLineWidth(streak.width * height * spread)
                context.strokeLineSegments(between: [from, to])
            }
        }
        for flake in scene.flakes(at: time) {
            guard let picture = picture(flake.symbol) else { continue }
            let side = flake.size * height
            context.saveGState()
            context.setAlpha(flake.alpha)
            context.translateBy(x: flake.x * width, y: flake.y * height)
            context.rotate(by: flake.angle)
            context.draw(picture, in: CGRect(x: -side / 2, y: -side / 2, width: side, height: side))
            context.restoreGState()
        }
    }

    /// 表情只画一次，之后贴图
    private func picture(_ symbol: String) -> CGImage? {
        if let ready = pictures[symbol] { return ready }
        let side = 72
        guard let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        let text = NSAttributedString(string: symbol, attributes: [.font: NSFont.systemFont(ofSize: Double(side) * 0.78)])
        let size = text.size()
        text.draw(at: NSPoint(x: (Double(side) - size.width) / 2, y: (Double(side) - size.height) / 2))
        NSGraphicsContext.restoreGraphicsState()
        let picture = context.makeImage()
        pictures[symbol] = picture
        return picture
    }
}
