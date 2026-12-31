import PetCore
import SwiftUI

/// 新人引导：左边是她，右边是这一步要做的事。
struct GuideView: View {
    static let windowSize = CGSize(width: 760, height: 580)

    @State var model: GuideModel
    @Environment(\.accessibilityReduceMotion) private var isStill

    init(model: GuideModel) { _model = State(initialValue: model) }

    var body: some View {
        HStack(spacing: 0) {
            GuideHost(model: model)
            Rectangle().fill(Theme.hairline).frame(width: 0.75)
            VStack(spacing: 0) {
                skip
                GuidePage(model: model).id(model.step).transition(.opacity)
                footer
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .foregroundStyle(Theme.ink)
        .tint(Theme.accent)
        .background { Paper() }
        .animation(isStill ? nil : .easeOut(duration: 0.18), value: model.step)
        // 换了人，主色跟着变；换了语言，字都要变
        .id("\(model.controller.config.character) \(model.controller.language.rawValue)")
        .onChange(of: model.controller.language) { model.languageChanged() }
        .frame(width: Self.windowSize.width, height: Self.windowSize.height)
    }

    private var skip: some View {
        HStack {
            Spacer()
            Button(L("跳过引导")) { model.finish(isDone: false) }
                .buttonStyle(.plain)
                .font(Theme.font(11.5, .medium))
                .foregroundStyle(Theme.faint)
                .opacity(model.isLast ? 0 : 1)
                .disabled(model.isLast)
        }
        .padding(.horizontal, 24)
        .padding(.top, 16)
    }

    private var footer: some View {
        ZStack {
            HStack {
                Button(L("上一步")) { model.back() }.buttonStyle(SoftButtonStyle(size: 13)).opacity(model.isFirst ? 0 : 1).disabled(model.isFirst)
                Spacer()
                Button(model.isLast ? L("开始吧") : L("下一步")) { model.next() }.buttonStyle(PrimaryButtonStyle(size: 13)).keyboardShortcut(.defaultAction)
            }
            ProgressDots(current: model.step.rawValue, count: GuideModel.Step.allCases.count)
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 14)
        .overlay(alignment: .top) { Rectangle().fill(Theme.hairline).frame(height: 0.75) }
    }
}

private struct ProgressDots: View {
    let current: Int
    let count: Int

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<count, id: \.self) { index in
                Capsule().fill(index == current ? Theme.deep : Theme.ink.opacity(index < current ? 0.32 : 0.16)).frame(width: index == current ? 16 : 6, height: 6)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L("第 {now} 步，共 {count} 步", ["now": "\(current + 1)", "count": "\(count)"]))
    }
}

/// 左边：她站在一张纸卡前面，头顶是她说的话。
private struct GuideHost: View {
    private static let width: CGFloat = 252

    let model: GuideModel

    private var pack: CharacterPack? { model.controller.pack }

    var body: some View {
        VStack(spacing: 4) {
            bubble
            figure
        }
        // 上面留给红黄绿三个按钮
        .padding(.top, 46)
        .padding(.bottom, 22)
        .frame(width: Self.width)
        .frame(maxHeight: .infinity)
        .background(LinearGradient(colors: [Theme.wash.opacity(0.6), Theme.wash.opacity(0.25)], startPoint: .top, endPoint: .bottom))
    }

    private var bubble: some View {
        Hugging(maxWidth: 196) {
            Text(model.words)
                .font(Theme.font(13, .medium))
                .lineSpacing(2.5)
                .lineLimit(7)
                .multilineTextAlignment(.leading)
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 10)
        .padding(.bottom, SpeechShape.tailHeight)
        .background { SpeechShape(isTailBelow: true, tail: 0).fill(Theme.raised).shadow(color: Theme.ink.opacity(0.13), radius: 4, y: 2) }
        .overlay { SpeechShape(isTailBelow: true, tail: 0).stroke(Theme.hairline, lineWidth: 0.75) }
        .frame(minHeight: 104, alignment: .bottom)
        .accessibilityElement(children: .combine)
    }

    private var figure: some View {
        ZStack(alignment: .bottom) {
            card
            if let pack, let portrait = model.settings.portrait(of: pack) {
                Image(decorative: portrait, scale: 1).resizable().interpolation(.high).scaledToFit().padding(.bottom, 34)
            }
        }
        .frame(maxHeight: .infinity)
    }

    /// 像拍立得那样，下面留一条写名字
    private var card: some View {
        VStack(spacing: 0) {
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(LinearGradient(colors: [Theme.accent.opacity(0.36), Theme.accent.opacity(0.10)], startPoint: .top, endPoint: .bottom))
                .padding(8)
            Text(model.controller.sheet.name).font(Theme.font(13, .bold)).lineLimit(1).padding(.bottom, 10).padding(.horizontal, 8)
        }
        .frame(width: 196, height: 226)
        .raisedCard(14)
        .rotationEffect(.degrees(-1.5))
    }
}
