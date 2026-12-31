import AppKit
import Observation
import PetCore
import SwiftUI

/// 气泡相对她的位置，尾巴照这个画；窗口挪动时更新。
@MainActor
@Observable
final class BubbleAnchor {
    private(set) var side = BubblePlacement.Side.above
    private(set) var tail: CGFloat = 0

    func move(to spot: BubblePlacement) {
        if side != spot.side { side = spot.side }
        if tail != spot.tail { tail = spot.tail }
    }
}

/// 圆角气泡，尾巴从下沿或上沿伸出来指着她
struct SpeechShape: Shape {
    static let tailHeight: CGFloat = 10
    private static let (radius, halfTail): (CGFloat, CGFloat) = (17, 10)

    let isTailBelow: Bool
    let tail: CGFloat

    func path(in rect: CGRect) -> Path {
        let body = CGRect(x: rect.minX, y: rect.minY + (isTailBelow ? 0 : Self.tailHeight), width: rect.width, height: rect.height - Self.tailHeight)
        let reach = max(0, body.width / 2 - Self.radius - Self.halfTail)
        let x = body.midX + min(max(tail, -reach), reach)
        // 尖端朝她那边稍微歪一点，像手画的
        let tip = CGPoint(x: x + min(max(tail - (x - body.midX), -7), 7) + 2, y: isTailBelow ? rect.maxY : rect.minY)
        let (root, inside): (CGFloat, CGFloat) = isTailBelow ? (body.maxY, -2) : (body.minY, 2)
        // 两边先鼓一点再收尖，不然像根刺
        let bulge = -inside * 1.6
        var tailPath = Path()
        tailPath.move(to: CGPoint(x: x - Self.halfTail, y: root + inside))
        tailPath.addLine(to: CGPoint(x: x - Self.halfTail, y: root))
        tailPath.addQuadCurve(to: tip, control: CGPoint(x: x - 3, y: root + bulge))
        tailPath.addQuadCurve(to: CGPoint(x: x + Self.halfTail, y: root), control: CGPoint(x: x + 6, y: root + bulge))
        tailPath.addLine(to: CGPoint(x: x + Self.halfTail, y: root + inside))
        tailPath.closeSubpath()
        return Path(roundedRect: body, cornerRadius: Self.radius, style: .continuous).union(tailPath)
    }
}

struct SpeechView: View {
    private static let maxLines = 7

    let note: SpeechNote
    let anchor: BubbleAnchor
    let controller: PetController
    @State private var isHovered = false

    private var isTailBelow: Bool { anchor.side != .below }

    var body: some View {
        Button { controller.tapSpeech(note) } label: {
            VStack(alignment: .leading, spacing: 5) {
                Hugging(maxWidth: 236) {
                    Text(note.text)
                        .font(Theme.font(13, .medium))
                        .lineSpacing(2.5)
                        .foregroundStyle(Theme.ink)
                        .multilineTextAlignment(.leading)
                        .lineLimit(Self.maxLines)
                }
                if let hint = note.hint {
                    HStack(spacing: 2) {
                        Text(hint)
                        Image(systemName: "chevron.right").font(.system(size: 8, weight: .bold))
                    }
                    .font(Theme.font(11, .semibold))
                    .foregroundStyle(Theme.deep)
                }
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 10)
            .padding(isTailBelow ? .bottom : .top, SpeechShape.tailHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(note.hint ?? L("打开聊天"))
        .floatingPaper(SpeechShape(isTailBelow: isTailBelow, tail: anchor.tail))
        .overlay(alignment: .topTrailing) { if isHovered { closeButton } }
        .onPointer { isInside in
            isHovered = isInside
            controller.holdSpeech(isInside)
            (isInside ? NSCursor.pointingHand : .arrow).set()
        }
    }

    /// 不想理她也能关掉，不用非得点开
    private var closeButton: some View {
        Button { controller.closeBubble() } label: {
            Image(systemName: "xmark")
                .font(.system(size: 8, weight: .heavy))
                .foregroundStyle(Theme.ink)
                .frame(width: 20, height: 20)
                .background(Circle().fill(Theme.raised).shadow(color: Theme.ink.opacity(0.25), radius: 2, y: 1))
                .overlay(Circle().strokeBorder(Theme.hairline))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .padding(Theme.shadowMargin - 8)
        .padding(.top, isTailBelow ? 0 : SpeechShape.tailHeight)
        .accessibilityLabel(L("知道了，收起来"))
    }
}
