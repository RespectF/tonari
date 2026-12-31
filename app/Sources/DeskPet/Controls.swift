import AppKit
import PetCore
import SwiftUI

/// 次要按钮：浅底胶囊
struct SoftButtonStyle: ButtonStyle {
    var size: CGFloat = 11

    func makeBody(configuration: Configuration) -> some View { PillButton(configuration: configuration, isPrimary: false, size: size) }
}

/// 主要按钮：主色胶囊，一个地方最多一个
struct PrimaryButtonStyle: ButtonStyle {
    var size: CGFloat = 11

    func makeBody(configuration: Configuration) -> some View { PillButton(configuration: configuration, isPrimary: true, size: size) }
}

private struct PillButton: View {
    let configuration: ButtonStyleConfiguration
    let isPrimary: Bool
    let size: CGFloat
    @Environment(\.isEnabled) private var isEnabled
    @State private var isHovered = false

    var body: some View {
        configuration.label
            .font(Theme.font(size, isPrimary ? .semibold : .medium))
            .foregroundStyle(isPrimary ? .white : configuration.role == .destructive ? Theme.danger : Theme.ink)
            .padding(.horizontal, size)
            .padding(.vertical, size * 0.45)
            .background {
                if isPrimary { Capsule(style: .circular).fill(Theme.primary) } else { Capsule(style: .circular).fill(Theme.raised) }
            }
            .overlay { if isHovered, isEnabled { Capsule(style: .circular).fill(isPrimary ? .white.opacity(0.12) : Theme.ink.opacity(0.05)) } }
            .overlay(Capsule(style: .circular).strokeBorder(isPrimary ? .white.opacity(0.25) : Theme.ink.opacity(0.13), lineWidth: 0.75))
            .shadow(color: Theme.ink.opacity(isPrimary ? 0.22 : 0.08), radius: 1.5, y: 1)
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .opacity(isEnabled ? 1 : 0.45)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
            .contentShape(Capsule(style: .circular))
            .onPointer { isHovered = $0 }
    }
}

/// 只有图标的小按钮；鼠标移上去浮出一块底色
struct IconButtonStyle: ButtonStyle {
    var side: CGFloat = 26

    func makeBody(configuration: Configuration) -> some View { Face(configuration: configuration, side: side) }

    private struct Face: View {
        let configuration: ButtonStyleConfiguration
        let side: CGFloat
        @Environment(\.isEnabled) private var isEnabled
        @State private var isHovered = false

        var body: some View {
            configuration.label
                .font(.system(size: side * 0.46, weight: .semibold))
                .foregroundStyle(Theme.ink.opacity(isEnabled ? (isHovered ? 1 : 0.72) : 0.3))
                .frame(width: side, height: side)
                .background(Circle().fill(Theme.ink.opacity(isEnabled && isHovered ? (configuration.isPressed ? 0.15 : 0.08) : 0)))
                .contentShape(Circle())
                .onPointer { isHovered = $0 }
                .animation(.easeOut(duration: 0.12), value: isHovered)
        }
    }
}

struct IconButton: View {
    let symbol: String
    let label: String
    var side: CGFloat = 26
    let action: () -> Void

    var body: some View {
        Button(action: action) { Image(systemName: symbol) }
            .buttonStyle(IconButtonStyle(side: side))
            .help(label)
            .accessibilityLabel(label)
    }
}

/// 角色头像，圆的，带一圈主色
struct Avatar: View {
    let image: CGImage?
    let side: CGFloat

    var body: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: [Theme.raised, Theme.wash], startPoint: .top, endPoint: .bottom))
            if let image { Image(decorative: image, scale: 1).resizable().interpolation(.high).scaledToFill() }
        }
        .frame(width: side, height: side)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(.white, lineWidth: side * 0.05))
        .overlay(Circle().stroke(Theme.accent.opacity(0.55), lineWidth: 1))
        .shadow(color: Theme.ink.opacity(0.16), radius: 2, y: 1)
        .accessibilityHidden(true)
    }
}

/// 她在想的时候，三个点轮流亮
struct ThinkingDots: View {
    @Environment(\.accessibilityReduceMotion) private var isStill

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 20, paused: isStill)) { context in
            let time = context.date.timeIntervalSinceReferenceDate
            HStack(spacing: 4) {
                ForEach(0..<3, id: \.self) { index in
                    let lift = isStill ? 0.5 : max(0, sin((time * 1.3 - Double(index) * 0.18) * 2 * .pi))
                    Circle().fill(Theme.deep.opacity(0.35 + 0.55 * lift)).frame(width: 6, height: 6).offset(y: -2.5 * lift)
                }
            }
        }
        .frame(height: 16)
        .accessibilityLabel(L("正在想"))
    }
}

extension View {
    /// 鼠标进出。系统的 onHover 在窗口没被激活时不一定有反应，她的气泡大多数时候都没激活。
    func onPointer(_ change: @escaping (Bool) -> Void) -> some View { background(PointerReader(onChange: change)) }

    /// 滚动条平时收起来，滚的时候才浮出细的一条
    func slimScroller() -> some View { background(ScrollerTamer().frame(width: 0, height: 0)) }
}

private struct PointerReader: NSViewRepresentable {
    let onChange: (Bool) -> Void

    func makeNSView(context: Context) -> Tracker { Tracker() }
    func updateNSView(_ view: Tracker, context: Context) { view.onChange = onChange }

    final class Tracker: NSView {
        var onChange: ((Bool) -> Void)?

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            trackingAreas.forEach(removeTrackingArea)
            addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
        }

        override func mouseEntered(with event: NSEvent) { onChange?(true) }
        override func mouseExited(with event: NSEvent) { onChange?(false) }
    }
}

/// 放在滚动内容里，找到外面那层滚动视图。
private struct ScrollerTamer: NSViewRepresentable {
    func makeNSView(context: Context) -> Finder { Finder() }
    func updateNSView(_ view: Finder, context: Context) { view.tame() }

    final class Finder: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            NotificationCenter.default.removeObserver(self)
            guard window != nil else { return }
            tame()
            // 系统设置里改了滚动条样式、插拔鼠标，都会被改回去
            NotificationCenter.default.addObserver(self, selector: #selector(tame), name: NSScroller.preferredScrollerStyleDidChangeNotification, object: nil)
        }

        @objc func tame() {
            DispatchQueue.main.async { [weak self] in
                guard let scroll = self?.enclosingScrollView, scroll.scrollerStyle != .overlay else { return }
                scroll.scrollerStyle = .overlay
            }
        }
    }
}

/// 内容短就刚好包住，长了就在 `maxWidth` 处换行；量出来的高度和真正摆的一致。
struct Hugging: Layout {
    let maxWidth: CGFloat

    private func size(of content: LayoutSubview) -> CGSize {
        content.sizeThatFits(ProposedViewSize(width: min(content.sizeThatFits(.unspecified).width, maxWidth), height: nil))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { subviews.first.map(size) ?? .zero }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: bounds.height))
    }
}
