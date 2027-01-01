import PetCore
import SwiftUI

/// 聊天窗里，输入框上面那几行：在后台办着什么、办到哪了。办完的说在聊天里，这里就没有了。
struct TaskStrip: View {
    /// 多了只露前几件，免得把聊天挤没了
    private static let shown = 3

    let tasks: [HandedTask]
    let controller: PetController

    var body: some View {
        VStack(spacing: 0) {
            ForEach(tasks.prefix(Self.shown)) { task in
                if task.id != tasks.first?.id { Rectangle().fill(Theme.hairline).frame(height: 0.75).padding(.leading, 30) }
                TaskRow(task: task, controller: controller)
            }
            if tasks.count > Self.shown {
                Text(L("还有 {count} 件排在后面", ["count": "\(tasks.count - Self.shown)"])).font(Theme.font(10)).foregroundStyle(Theme.faint).padding(.bottom, 5)
            }
        }
        .sunken(12)
    }
}

private struct TaskRow: View {
    let task: HandedTask
    let controller: PetController

    private var status: String {
        switch task.state {
        case .queued: L("排着队")
        case .away: task.activity ?? ""
        case .running: task.activity ?? (task.steps == 0 ? L("刚开始办…") : L("正在想下一步…"))
        case .waiting: task.activity ?? L("等你点头")
        case .failed: L("没办成：{reason}", ["reason": task.problem ?? ""])
        }
    }

    private var isFailed: Bool { task.state == .failed }

    var body: some View {
        HStack(spacing: 8) {
            mark.frame(width: 14)
            VStack(alignment: .leading, spacing: 1) {
                Text(task.title).font(Theme.font(12, .semibold)).foregroundStyle(Theme.ink)
                Text(status)
                    .font(Theme.font(10.5))
                    .foregroundStyle(isFailed ? Theme.danger : Theme.faint)
                    .contentTransition(.opacity)
                    .animation(.easeOut(duration: 0.2), value: status)
            }
            .lineLimit(1)
            .help(isFailed ? status : task.title)
            Spacer(minLength: 0)
            if isFailed { Button(L("再试一次")) { controller.tasks.retry(task) }.buttonStyle(SoftButtonStyle(size: 11)) }
            IconButton(symbol: "xmark", label: isFailed ? L("知道了") : task.ask?.question.look.no ?? L("不办了"), side: 22) { if isFailed { controller.tasks.dismiss(task) } else { controller.tasks.cancel(task) } }
        }
        .padding(.leading, 10)
        .padding(.trailing, 5)
        .padding(.vertical, 5)
    }

    @ViewBuilder private var mark: some View {
        switch task.state {
        case .running: ProgressView().controlSize(.mini)
        case .queued, .away: Image(systemName: "clock").font(.system(size: 11)).foregroundStyle(Theme.faint)
        case .waiting: Image(systemName: "hand.raised.fill").font(.system(size: 11)).foregroundStyle(Theme.deep)
        case .failed: Image(systemName: "exclamationmark.circle.fill").font(.system(size: 12)).foregroundStyle(Theme.danger)
        }
    }
}
