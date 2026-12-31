import PetCore
import SwiftUI

/// 输入框里打了 `/`：挑一个教过的做法。
struct SkillPicker: View {
    let choices: [Skill]
    let chosen: Int
    /// 一样都没教过时，点一下去设置里教
    let onTeach: () -> Void
    let onPick: (Skill) -> Void

    /// 斜杠后面打的字能对上的；没在打斜杠返回 nil
    static func choices(for typed: String, in skills: [Skill]) -> [Skill]? {
        guard let wanted = Skill.typing(typed) else { return nil }
        return wanted.isEmpty ? skills : skills.filter { $0.name.localizedCaseInsensitiveContains(wanted) }
    }

    var body: some View {
        ScrollViewReader { scroller in
            ScrollView {
                VStack(spacing: 0) {
                    if choices.isEmpty { row(L("还没教过她做法"), L("去「设置 → 本事」里教"), isChosen: false, action: onTeach) }
                    ForEach(Array(choices.enumerated()), id: \.element.id) { index, skill in
                        if index > 0 { Rectangle().fill(Theme.hairline).frame(height: 0.75) }
                        row("/\(skill.name)", skill.summary, isChosen: index == chosen) { onPick(skill) }.id(index)
                    }
                }
            }
            // 常显的滚动条会占掉右边一条，选中的底色就铺不满
            .scrollIndicators(.never)
            .frame(maxHeight: 176)
            .fixedSize(horizontal: false, vertical: true)
            .onChange(of: chosen) { scroller.scrollTo(chosen) }
        }
        .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
        .raisedCard(13)
    }

    private func row(_ title: String, _ summary: String, isChosen: Bool, action: @escaping () -> Void) -> some View { PickerRow(title: title, summary: summary, isChosen: isChosen, action: action) }
}

private struct PickerRow: View {
    let title: String
    let summary: String
    let isChosen: Bool
    let action: () -> Void
    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(Theme.font(12.5, .semibold))
                Text(summary).font(Theme.font(11)).foregroundStyle(Theme.faint)
            }
            .foregroundStyle(Theme.ink)
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(Theme.accent.opacity(isChosen || isHovered ? 0.13 : 0))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onPointer { isHovered = $0 }
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}

/// 用了外面的工具、翻了做法：一行小字，点开看发了什么、收到什么。
struct TraceRow: View {
    let text: String
    let trace: ChatMessage.Trace
    @State var isOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button { withAnimation(.easeOut(duration: 0.15)) { isOpen.toggle() } } label: {
                HStack(spacing: 5) {
                    Text(text).multilineTextAlignment(.leading)
                    Image(systemName: "chevron.right").font(.system(size: 8, weight: .bold)).rotationEffect(.degrees(isOpen ? 90 : 0))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(L("点开看发了什么、收到什么"))
            if isOpen {
                part(L("发了"), trace.sent)
                part(L("收到"), trace.got)
            }
        }
        .font(Theme.font(11))
        .foregroundStyle(Theme.faint)
        .padding(.horizontal, 11)
        .padding(.vertical, 4)
        .sunken(11)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 1)
    }

    private func part(_ title: String, _ content: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Text(title).fontWeight(.semibold).fixedSize()
            ScrollView { Text(content).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).slimScroller() }
                .frame(maxHeight: 132)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
