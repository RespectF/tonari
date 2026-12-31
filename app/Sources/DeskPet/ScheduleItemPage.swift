import PetCore
import SwiftUI

/// 一件定时：叫什么、什么时候、到点以后怎么办、能用哪些工具，加上最近几次办得怎样。
struct ScheduleItemPage: View {
    @Bindable var desk: ScheduleDesk
    let isNew: Bool
    @State private var isConfirming = false

    private var isTask: Bool { desk.form.kind == .task }
    private var title: String { !desk.form.title.isEmpty ? desk.form.title : isTask ? L("自己写一件") : L("加一个") }

    var body: some View {
        VStack(spacing: 0) {
            SettingsPage(title: title, summary: isTask ? L("到点她去办，办好了告诉你。") : L("到点她冒个泡说一句，不用模型。"), back: .init(title: L("定时")) { desk.goBack() }) {
                if let owner = desk.editing?.owner { RiskNote(text: L("这件归{name}。她不在桌面上的时候，到点会先问你要不要交给现在这位。", ["name": owner])) }
                SettingsGroup(title: "") {
                    SettingsField(title: L("叫它")) { TextField(L("叫它"), text: $desk.form.title, prompt: Text(isTask ? L("例如：早报") : L("例如：起来走走"))).labelsHidden().paperField() }
                    SettingsField(title: isTask ? L("办什么") : L("说什么")) {
                        TextField(isTask ? L("办什么") : L("说什么"), text: $desk.form.brief, prompt: Text(isTask ? L("要办成什么样。到时候她看不到你们的聊天，写清楚些") : L("到点她要说的话")), axis: .vertical).labelsHidden().lineLimit(isTask ? 3...8 : 2...5).paperField()
                    }
                }
                WhenGroup(when: $desk.form.when, timing: desk.timing)
                if isTask {
                    SettingsGroup(title: L("到点以后"), note: hint) {
                        Picker(L("到点以后"), selection: $desk.form.mode) {
                            Text(L("先问我一声")).tag(ScheduleForm.Mode.ask)
                            Text(L("直接去办")).tag(ScheduleForm.Mode.go)
                        }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                    }
                    ScheduleTools(desk: desk)
                }
                if let item = desk.editing { past(item) }
            }
            footer
        }
    }

    private var hint: String {
        let isRisky = desk.schedule?.asksFirst == true
        return switch desk.form.mode {
        case .ask: isRisky ? L("到点冒个泡，你点一下她再办。用 Claude Code 订阅时建议选这个：官方说订阅额度是给普通个人使用的，没写自动跑算不算。") : L("到点冒个泡，你点一下她再办。")
        case .go: isRisky ? L("你不在也照常办，结果留着等你回来。用 Claude Code 订阅的话，风险自己掂量：官方没写自动跑算不算个人使用。") : L("你不在也照常办，结果留着等你回来。")
        }
    }

    @ViewBuilder private func past(_ item: SchedulePage.Item) -> some View {
        SettingsGroup(title: L("最近几次")) {
            ForEach(Array(item.history.enumerated()), id: \.offset) { _, one in
                HStack(alignment: .firstTextBaseline, spacing: 9) {
                    Image(systemName: one.isDone ? "checkmark" : "minus").font(.system(size: 10, weight: .bold)).foregroundStyle(one.isDone ? Color(nsColor: .systemGreen) : Theme.faint).frame(width: 14).accessibilityHidden(true)
                    Text(one.day).font(Theme.font(12)).foregroundStyle(Theme.faint).monospacedDigit().frame(width: 134, alignment: .leading)
                    Text(one.text).font(Theme.font(12)).fixedSize(horizontal: false, vertical: true)
                }
            }
            if item.history.isEmpty { Text(L("还没到过点")).font(Theme.font(12)).foregroundStyle(Theme.faint) }
        }
        HStack(spacing: 8) {
            if item.kind == .task { Button(L("现在办一次")) { desk.runNow(item) } }
            Button(L("不要了"), role: .destructive) { isConfirming = true }
                .confirmationDialog(L("不要「{name}」了？", ["name": item.title]), isPresented: $isConfirming) { Button(L("不要了"), role: .destructive) { desk.remove(item) } }
        }
        .buttonStyle(SoftButtonStyle(size: 12))
    }

    private var footer: some View {
        SettingsFooter(notice: desk.notice) {
            Spacer()
            Button(L("算了")) { desk.goBack() }
            Button(isNew ? L("定下") : L("保存")) { desk.save() }.buttonStyle(PrimaryButtonStyle(size: 12)).disabled(desk.form.isBlank)
        }
    }
}

// MARK: 什么时候

private struct WhenGroup: View {
    @Binding var when: ScheduleWhen
    let timing: ScheduleTiming?

    var body: some View {
        SettingsGroup(title: L("什么时候")) {
            SettingsField(title: L("重复")) {
                Picker(L("重复"), selection: Binding(get: { when.pace }, set: { when = when.turned(to: $0, now: Date()) })) {
                    Text(L("每天")).tag(ScheduleWhen.Pace.daily)
                    Text(L("每周")).tag(ScheduleWhen.Pace.weekly)
                    Text(L("每月")).tag(ScheduleWhen.Pace.monthly)
                    Text(L("只一次")).tag(ScheduleWhen.Pace.once)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
            }
            switch when.pace {
            case .daily: EmptyView()
            case .weekly: SettingsField(title: L("周几")) { days }
            case .monthly: SettingsField(title: L("几号")) { date }
            case .once: SettingsField(title: L("哪天")) { DatePicker(L("哪天"), selection: day, displayedComponents: .date).labelsHidden().datePickerStyle(.compact) }
            }
            SettingsField(title: L("几点")) {
                DatePicker(L("几点"), selection: time, displayedComponents: .hourAndMinute).labelsHidden().datePickerStyle(.compact)
                Spacer(minLength: 8)
                if let timing { Text(timing.next).font(Theme.font(12)).foregroundStyle(timing.isRight ? Theme.faint : Theme.danger) }
            }
        }
    }

    private var days: some View {
        HStack(spacing: 6) {
            ForEach(Array(LocalDate.weekdayNames.enumerated()), id: \.offset) { index, name in
                let (day, picked) = (index + 1, when.days ?? [])
                let isOn = picked.contains(day)
                Button { when.days = isOn ? picked.filter { $0 != day } : (picked + [day]).sorted() } label: {
                    Text(name).font(Theme.font(12, .semibold)).foregroundStyle(isOn ? .white : Theme.ink).frame(minWidth: 28, minHeight: 28).padding(.horizontal, name.count > 1 ? 5 : 0)
                        .background(Capsule().fill(isOn ? Theme.deep : Theme.ink.opacity(0.07))).contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(isOn ? .isSelected : [])
            }
            Spacer(minLength: 0)
        }
    }

    private var date: some View {
        HStack(spacing: 9) {
            Picker(L("几号"), selection: Binding(get: { when.date ?? 1 }, set: { when.date = $0 })) { ForEach(1...31, id: \.self) { Text(L("{date} 号", ["date": "\($0)"])).tag($0) } }.labelsHidden().fixedSize()
            if (when.date ?? 1) > 28 { Text(L("没有这一天的月份，放在最后一天")).font(Theme.font(11)).foregroundStyle(Theme.faint) }
            Spacer(minLength: 0)
        }
    }

    private var day: Binding<Date> { Binding(get: { when.moment(now: Date()) }, set: { when.day = ScheduleWhen.key(of: $0) }) }
    private var time: Binding<Date> { Binding(get: { when.moment(now: Date()) }, set: { when.time = LocalDate.time($0) }) }
}

// MARK: 能用什么

private struct ScheduleTools: View {
    @Bindable var desk: ScheduleDesk

    /// 工具后来断开了，也列出来，免得以为没选过
    private var choices: [ScheduleChoice] {
        let known = desk.schedule?.choices ?? []
        return known + desk.form.uses.filter { name in !known.contains { $0.name == name } }.map { ScheduleChoice(name: $0, label: $0, detail: L("现在用不了，接上以后才行")) }
    }

    var body: some View {
        SettingsGroup(title: L("她到时候能用什么"), note: L("没打开的，她到时候用不了。外接的工具在「本事」里接好后也会列在这里。")) {
            ForEach(choices) { choice in
                row(choice)
                if choice.name == "get_weather", desk.form.uses.contains(choice.name) { CityPicker(desk: desk) }
            }
        }
    }

    private func row(_ choice: ScheduleChoice) -> some View {
        let isOn = desk.form.uses.contains(choice.name)
        return HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(choice.label).font(Theme.font(13, .medium)).lineLimit(1)
                    Tag(text: choice.isAsking ? L("会先问你") : L("不用问"), isStrong: choice.isAsking)
                }
                Text(choice.detail).font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
            .opacity(isOn ? 1 : 0.55)
            Spacer(minLength: 0)
            if choice.canSkip, isOn {
                Picker(L("{name}要不要问", ["name": choice.label]), selection: $desk.form.canNote) {
                    Text(L("每次问我")).tag(false)
                    Text(L("不用再问")).tag(true)
                }
                .labelsHidden()
                .controlSize(.small)
                .fixedSize()
            }
            SmallSwitch(label: L("开着{name}", ["name": choice.label]), isOn: isOn) { desk.flip(choice.name, isOn: $0) }
        }
    }
}

/// 查天气的是哪个城市。同名的很多，写清是哪个省的给你挑
private struct CityPicker: View {
    @Bindable var desk: ScheduleDesk

    private var places: [SchedulePlace] { desk.found?.places ?? [] }

    private var trouble: String? {
        guard let found = desk.found else { return nil }
        if found.places.isEmpty { return L("没找到这个城市，换成拼音或英文名试试") }
        return found.isSure ? nil : L("这些都是同名的小地方。要找的是大城市的话，换成拼音或英文名再找")
    }

    var body: some View {
        SettingsField(title: L("哪个城市")) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    TextField(L("哪个城市"), text: $desk.city, prompt: Text(L("城市名，例如 杭州"))).labelsHidden().paperField().onSubmit(find)
                    Button(L("找一下"), action: find).buttonStyle(SoftButtonStyle(size: 12)).disabled(desk.isFinding || desk.city.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                if places.count > 1 || (desk.form.place == nil && !places.isEmpty) {
                    Picker(L("是哪一个"), selection: $desk.form.place) {
                        if desk.form.place == nil { Text(L("选一个…")).tag(SchedulePlace?.none) }
                        ForEach(places, id: \.self) { Text($0.label).tag(Optional($0)) }
                    }
                    .labelsHidden()
                    .fixedSize()
                } else if let place = desk.form.place {
                    Label(place.label, systemImage: "checkmark").font(Theme.font(12)).foregroundStyle(Theme.faint)
                }
                if let trouble { Text(trouble).font(Theme.font(11)).foregroundStyle(Theme.danger).fixedSize(horizontal: false, vertical: true) }
            }
        }
    }

    private func find() { Task { await desk.findCity() } }
}
