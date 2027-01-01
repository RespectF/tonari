import PetCore
import SwiftUI

/// 「角色和模型」里的用量，只在用自己的 API 时出现。聊着聊着数字会自己变
struct UsageSettings: View {
    let paths: PetPaths
    @State private var summary: UsageBook.Summary

    init(paths: PetPaths) {
        self.paths = paths
        _summary = State(initialValue: UsageKeeper.summary(paths))
    }

    var body: some View {
        SettingsGroup(title: L("Token 用量"), note: notes) {
            HStack(spacing: 0) {
                stat(L("今天"), summary.today)
                stat(L("近 7 天"), summary.week)
                stat(L("本月"), summary.month)
            }
            if summary.models.count > 1 {
                ForEach(summary.models) { item in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.model).font(Theme.font(13, .semibold))
                            Text(L("{service} · {count} 次请求", ["service": item.service, "count": exact(item.total.calls)])).font(Theme.font(11)).foregroundStyle(Theme.faint)
                        }
                        Spacer()
                        Text(short(item.total.tokens)).font(Theme.font(13, .semibold)).monospacedDigit()
                    }
                }
            }
        }
        .onAppear(perform: read)
        .onReceive(NotificationCenter.default.publisher(for: UsageKeeper.changed)) { _ in read() }
    }

    private func stat(_ title: String, _ total: UsageBook.Total) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(Theme.font(11)).foregroundStyle(Theme.faint)
            Text(short(total.tokens)).font(Theme.font(19, .bold)).monospacedDigit()
            Text(L("输入 {input} · 输出 {output}", ["input": short(total.input), "output": short(total.output)])).font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .help("\(L("输入")) \(exact(total.input)) · \(L("输出")) \(exact(total.output))")
    }

    private var notes: String {
        let month = summary.month
        return [
            month.cached > 0 ? L("本月输入命中缓存 {count}", ["count": short(month.cached)]) : nil,
            month.missed > 0 ? L("{count} 次请求没拿到用量", ["count": exact(month.missed)]) : nil,
            L("以服务商账单为准"),
        ].compactMap(\.self).joined(separator: " · ")
    }

    private func read() { summary = UsageKeeper.summary(paths) }
    /// 12.3万、1.2M
    private func short(_ count: Int) -> String { count.formatted(.number.notation(.compactName).precision(.fractionLength(0...1)).locale(Language.current.locale)) }
    private func exact(_ count: Int) -> String { count.formatted(.number.locale(Language.current.locale)) }
}
