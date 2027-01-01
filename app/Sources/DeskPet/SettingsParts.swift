import PetCore
import SwiftUI

/// 设置里的一页：标题、一句说明，下面是一组组卡片
struct SettingsPage<Content: View>: View {
    /// 里面一层的页，标题上方有个返回
    struct Back {
        let title: String
        let action: () -> Void
    }

    let title: String
    var summary = ""
    var back: Back?
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    if let back {
                        Button(action: back.action) { Label(back.title, systemImage: "chevron.left").font(Theme.font(12, .medium)).foregroundStyle(Theme.deep).contentShape(Rectangle()) }
                            .buttonStyle(.plain).padding(.bottom, 6)
                    }
                    Text(title).font(Theme.font(20, .bold))
                    if !summary.isEmpty { Text(summary).font(Theme.font(12)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true) }
                }
                content
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 26)
            .padding(.top, 34)
            .padding(.bottom, 26)
            .contentShape(Rectangle())
            // 点空白处就算改好了
            .onTapGesture { NSApp.keyWindow?.makeFirstResponder(nil) }
            .slimScroller()
        }
    }
}

/// 一张卡片，里面几行，行间一条细线
struct SettingsGroup<Content: View>: View {
    let title: String
    var note = ""
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            if !title.isEmpty { Text(title).font(Theme.font(12, .bold)).foregroundStyle(Theme.faint).padding(.leading, 4) }
            Group(subviews: content) { rows in
                VStack(spacing: 0) {
                    ForEach(rows) { row in
                        row.padding(.horizontal, 14).padding(.vertical, 10).frame(maxWidth: .infinity, alignment: .leading)
                        if row.id != rows.last?.id { Rectangle().fill(Theme.hairline).frame(height: 0.75).padding(.leading, 14) }
                    }
                }
                .raisedCard()
            }
            if !note.isEmpty { Text(note).font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4) }
        }
    }
}

/// 贴在页底的一条：上面是提示，下面是按钮
struct SettingsFooter<Buttons: View>: View {
    let notice: SettingsModel.Notice?
    @ViewBuilder let buttons: Buttons

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            if let notice {
                Label(notice.text, systemImage: notice.isError ? "exclamationmark.circle.fill" : "checkmark.circle.fill")
                    .font(Theme.font(12))
                    .foregroundStyle(notice.isError ? Theme.danger : Theme.ink)
                    .lineLimit(3).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 8) { buttons }.buttonStyle(SoftButtonStyle(size: 12))
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 13)
        .background(Theme.raised.opacity(0.7))
        .overlay(alignment: .top) { Rectangle().fill(Theme.hairline).frame(height: 0.75) }
    }
}

/// 左边名字和说明，右边一个控件
struct SettingsRow<Control: View>: View {
    let title: String
    var note = ""
    @ViewBuilder let control: Control

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Theme.font(13, .medium))
                if !note.isEmpty { Text(note).font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true) }
            }
            Spacer(minLength: 0)
            control
        }
    }
}

struct SettingsToggle: View {
    let title: String
    var note = ""
    let isOn: Binding<Bool>

    var body: some View {
        SettingsRow(title: title, note: note) { Toggle(title, isOn: isOn).toggleStyle(.switch).controlSize(.small).labelsHidden() }
    }
}

/// 左边固定宽度的名字，右边占满的输入框
struct SettingsField<Field: View>: View {
    let title: String
    @ViewBuilder let field: Field

    /// 英文、日文的名字长，宽一点；再长就换行
    private var titleWidth: CGFloat { [.en, .ja].contains(Language.current) ? 88 : 62 }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(title).font(Theme.font(13, .medium)).fixedSize(horizontal: false, vertical: true).frame(width: titleWidth, alignment: .leading)
            field
        }
    }
}

extension View {
    /// 压进纸里的输入框
    func paperField() -> some View {
        textFieldStyle(.plain)
            .font(Theme.font(12.5))
            .padding(.horizontal, 9)
            .padding(.vertical, 6)
            .sunken(8)
    }
}
