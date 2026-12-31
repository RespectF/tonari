import PetCore
import SwiftUI

/// 「定时」：到点叫你一声，或者到点去办一件事。
struct ScheduleSettings: View {
    let model: SettingsModel

    private var desk: ScheduleDesk { model.schedule }

    var body: some View {
        Group {
            switch desk.page {
            case let .item(id) where desk.schedule != nil: ScheduleItemPage(desk: desk, isNew: id == nil)
            default: ScheduleList(model: model, desk: desk)
            }
        }
        // 每一页都从最上面看起
        .id(desk.page)
    }
}

// MARK: 清单

private struct ScheduleList: View {
    let model: SettingsModel
    let desk: ScheduleDesk

    var body: some View {
        SettingsPage(title: L("定时"), summary: L("到点叫你一声，或者到点去办一件事。直接在聊天里跟她说也行。")) {
            if let schedule = desk.schedule { content(schedule) } else { closed }
        }
    }

    /// 核心没在跑：关着，或者正在起来
    @ViewBuilder private var closed: some View {
        let config = model.controller.config
        if config.tools, config.tasks {
            RiskNote(text: model.controller.tasks.isAvailable ? L("后台还没开起来，等一会儿再看。") : L("这一份里没带后台要用的程序，定时用不了。装下载包里的那个就有。"))
        } else {
            RiskNote(text: config.tools ? L("「在后台办交代的事」关着，定时也停了。") : L("「动手帮忙」关着，这一页的东西都停用了。")) {
                Button(L("打开")) { model.change { ($0.tools, $0.tasks) = (true, true) } }.buttonStyle(SoftButtonStyle(size: 12))
            }
        }
    }

    @ViewBuilder private func content(_ schedule: SchedulePage) -> some View {
        let tasks = schedule.items.filter { $0.kind == .task }
        if !schedule.starters.isEmpty {
            VStack(alignment: .leading, spacing: 7) {
                Text(tasks.isEmpty ? L("从这几样开始，点了还能改") : L("还可以试试")).font(Theme.font(12, .bold)).foregroundStyle(Theme.faint).padding(.leading, 4)
                HStack(alignment: .top, spacing: 11) { ForEach(schedule.starters) { StarterCard(starter: $0) { desk.start($0) } } }.fixedSize(horizontal: false, vertical: true)
            }
        }
        section(L("到点去办"), tasks, add: L("自己写一件…"), kind: .task, note: L("用的是当前模型的额度，每件一天最多一次，也算在「每天最多接几件」里。"))
        section(L("到点叫你"), schedule.items.filter { $0.kind == .remind }, add: L("加一个…"), kind: .remind, note: L("只说一句话，不用模型，不花额度。"))
        if let notice = desk.notice, notice.isError { Problem(text: notice.text) }
        Text(L("电脑开着、她在桌面上才行。睡着或关机错过的，当天打开会补一次，隔天就算了。")).font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
    }

    private func section(_ title: String, _ items: [SchedulePage.Item], add: String, kind: ScheduleForm.Kind, note: String) -> some View {
        SettingsGroup(title: title, note: note) {
            ForEach(items) { ScheduleRow(item: $0, desk: desk) }
            if items.isEmpty { Text(L("还没有")).font(Theme.font(12)).foregroundStyle(Theme.faint) }
            Button(add) { desk.start(kind) }.buttonStyle(SoftButtonStyle(size: 12))
        }
    }
}

private struct StarterCard: View {
    let starter: SchedulePage.Starter
    let action: (SchedulePage.Starter) -> Void
    @State private var isHovered = false

    var body: some View {
        Button { action(starter) } label: {
            VStack(alignment: .leading, spacing: 3) {
                Text(starter.title).font(Theme.font(13, .semibold))
                Text(starter.detail).font(Theme.font(11)).foregroundStyle(Theme.faint).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 4)
                Text(starter.timing).font(Theme.font(10.5, .semibold)).foregroundStyle(Theme.deep)
            }
            .padding(12)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .raisedCard(14, stroke: isHovered ? Theme.accent : Theme.hairline)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onPointer { isHovered = $0 }
    }
}

private struct ScheduleRow: View {
    let item: SchedulePage.Item
    let desk: ScheduleDesk

    private var isDim: Bool { !item.isOn || item.isOver }

    var body: some View {
        HStack(spacing: 10) {
            Group {
                Image(systemName: item.kind == .task ? "sparkles" : "bell").font(.system(size: 13, weight: .medium)).foregroundStyle(Theme.deep).frame(width: 18).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(item.title).font(Theme.font(13, .medium)).lineLimit(1)
                        if let owner = item.owner { Tag(text: owner) }
                    }
                    Text("\(item.timing) · \(item.status)").font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(1).help(item.status)
                }
            }
            .opacity(isDim ? 0.5 : 1)
            Spacer(minLength: 0)
            Button(L("管理")) { desk.edit(item) }.buttonStyle(SoftButtonStyle())
            if !item.isOver { SmallSwitch(label: L("开着{name}", ["name": item.title]), isOn: item.isOn) { desk.turn(item, isOn: $0) } }
        }
    }
}
