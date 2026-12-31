import PetCore
import SwiftUI

/// 一个编程助手：左边名字和说明，右边是“接上”按钮，或者眼下的状态。
struct CoderRow<Extra: View>: View {
    let coder: Coder
    let connector: CoderConnector
    /// 名字下面那行，例如最近一次报信；刚接上或没接成时让位给结果
    var note: String?
    @ViewBuilder var extra: Extra

    private var state: CoderConnector.State { connector.state(of: coder) }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(coder.name).font(Theme.font(13.5, .bold))
                switch state {
                case let .done(text): line(text, Theme.deep, .medium)
                case let .failed(reason): line(reason, Theme.danger, .medium).textSelection(.enabled)
                default: if let note { line(note, Theme.faint, .regular) }
                }
            }
            .opacity(state == .missing ? 0.55 : 1)
            Spacer(minLength: 0)
            HStack(spacing: 7) {
                extra
                control
            }
            .fixedSize()
        }
        .padding(.vertical, 2)
    }

    private func line(_ text: String, _ color: Color, _ weight: Font.Weight) -> some View {
        Text(text).font(Theme.font(11, weight)).foregroundStyle(color).fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var control: some View {
        switch state {
        case .missing: Text(L("没找到")).font(Theme.font(11.5, .medium)).foregroundStyle(Theme.faint)
        case .ready: button(L("接上"))
        case .failed: button(L("再试一次"))
        case .connecting:
            HStack(spacing: 6) {
                ProgressView().controlSize(.mini)
                Text(L("正在接…")).font(Theme.font(11.5, .medium)).foregroundStyle(Theme.faint)
            }
        case .connected, .done: StatusTag(text: L("已接上"))
        }
    }

    private func button(_ title: String) -> some View {
        Button(title) { connector.connect(coder) }.buttonStyle(PrimaryButtonStyle(size: 11.5)).disabled(connector.source.script == nil).accessibilityLabel("\(title) \(coder.name)")
    }
}

/// 绿点加几个字：已装好、已接上、连上了
struct StatusTag: View {
    let text: String

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "checkmark.circle.fill").font(.system(size: 11)).foregroundStyle(Color(nsColor: .systemGreen)).accessibilityHidden(true)
            Text(text).font(Theme.font(11.5, .semibold)).foregroundStyle(Theme.ink)
        }
        .fixedSize()
    }
}
