import PetCore
import SwiftUI

/// 「本事」：接外面的工具（MCP），教她做法（skill）。
struct AbilitySettings: View {
    let model: SettingsModel

    private var desk: AbilityDesk { model.abilities }

    var body: some View {
        Group {
            switch desk.page {
            case .list: AbilityList(model: model, desk: desk)
            case .adding: AddServerPage(desk: desk)
            case .picking: ServerPage(desk: desk, server: model.controller.abilities.outside.candidate, isNew: true)
            case let .server(id): ServerPage(desk: desk, server: model.controller.abilities.outside.servers.first { $0.id == id }, isNew: false)
            case .shelf: ShelfPage(desk: desk)
            case let .skill(name): SkillPage(desk: desk, skill: model.controller.abilities.shelf.skills.first { $0.name == name })
            }
        }
        // 每一页都从最上面看起
        .id(desk.page)
    }
}

/// 出错时红色的一行
struct Problem: View {
    let text: String?

    var body: some View {
        if let text { Text(text).font(Theme.font(12)).foregroundStyle(Theme.danger).textSelection(.enabled).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4) }
    }
}

/// 要你留神的一段话
struct RiskNote<Extra: View>: View {
    let text: String
    @ViewBuilder var extra: Extra

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "hand.raised.fill").font(.system(size: 11)).foregroundStyle(Theme.deep).accessibilityHidden(true)
            Text(text).font(Theme.font(12)).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            extra
        }
        .padding(.horizontal, 13)
        .padding(.vertical, 10)
        .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.accent.opacity(0.10)))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.accent.opacity(0.28), lineWidth: 0.75))
    }
}

extension RiskNote where Extra == EmptyView { init(text: String) { self.init(text: text) { EmptyView() } } }

/// 名字旁边的小标签
struct Tag: View {
    let text: String
    var isStrong = false

    var body: some View {
        Text(text)
            .font(Theme.font(10, .semibold))
            .foregroundStyle(isStrong ? Theme.deep : Theme.faint)
            .padding(.horizontal, 6)
            .padding(.vertical, 1.5)
            .background(Capsule().fill(isStrong ? Theme.accent.opacity(0.16) : Theme.ink.opacity(0.06)))
            .fixedSize()
    }
}

// MARK: 清单

private struct AbilityList: View {
    let model: SettingsModel
    let desk: AbilityDesk

    private var abilities: Abilities { model.controller.abilities }
    private var servers: [OutsideServer] { abilities.outside.servers }
    private var skills: [Skill] { abilities.shelf.skills }

    var body: some View {
        SettingsPage(title: L("本事"), summary: L("她自带开应用、定提醒这些小事。在这里接上外面的工具，或教她一套做法。几个角色共用。")) {
            if !model.controller.config.tools {
                RiskNote(text: L("「动手帮忙」关着，这一页的东西都停用了。")) { Button(L("打开")) { model.change { $0.tools = true } }.buttonStyle(SoftButtonStyle(size: 12)) }
            }
            SettingsGroup(title: L("外接的工具（MCP）"), note: L("默认每次用之前都会弹卡片问你。")) {
                ForEach(servers) { ServerRow(server: $0, state: abilities.outside.state(of: $0), desk: desk) }
                if servers.isEmpty { empty(L("还没接。查天气、看路况、记看板，有 MCP 的都能接")) }
                Button(L("接一个…")) { desk.go(.adding) }.buttonStyle(SoftButtonStyle(size: 12))
            }
            SettingsGroup(title: L("教过的做法（skill）"), note: L("聊到相关的事她自己会翻，也可以在聊天里打 / 点名。只读说明，不运行里面的脚本。")) {
                ForEach(skills) { SkillRow(skill: $0, desk: desk) }
                if skills.isEmpty { empty(L("还没教。比如周报怎么写、行李怎么收")) }
                HStack(spacing: 8) {
                    Button(L("从 Claude Code、Codex 里挑…")) { desk.go(.shelf) }
                    Button(L("选一个文件夹…")) { desk.teachFolder() }
                }
                .buttonStyle(SoftButtonStyle(size: 12))
            }
            Problem(text: desk.problem)
            if abilities.outside.openCount > 0 || !abilities.shelf.active.isEmpty {
                Text(L("开着 {count} 个外接工具，最多 {max} 个。每句话会多带约 {words} 字的说明，用的是当前模型的额度。", ["count": "\(abilities.outside.openCount)", "max": "\(OutsideTool.maxOpen)", "words": abilities.weight.formatted()]))
                    .font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
            }
        }
    }

    private func empty(_ text: String) -> some View { Text(text).font(Theme.font(12)).foregroundStyle(Theme.faint) }
}

private struct ServerRow: View {
    let server: OutsideServer
    let state: OutsideTools.State
    let desk: AbilityDesk

    private var place: String { if case let .web(url) = server.how { url.host() ?? "" } else { L("在这台电脑上运行") } }

    private var status: (text: String, color: Color) {
        switch state {
        case let .down(reason): (reason, Theme.danger)
        case .opening: (L("正在连……"), Theme.faint)
        case .on, .off: ("\(L("开了 {count} 个工具", ["count": "\(server.openTools.count)"])) · \(place)", Theme.faint)
        }
    }

    private var light: Color {
        switch state {
        case .on: Color(nsColor: .systemGreen)
        case .off: Theme.ink.opacity(0.22)
        case .opening: Theme.accent
        case .down: Theme.danger
        }
    }

    var body: some View {
        HStack(spacing: 10) {
            Circle().fill(light).frame(width: 7, height: 7).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(server.name).font(Theme.font(13, .medium)).lineLimit(1)
                Text(status.text).font(Theme.font(11)).foregroundStyle(status.color).lineLimit(2).help(status.text)
            }
            Spacer(minLength: 0)
            if case .down = state { Button(L("再连一次")) { desk.abilities.outside.retry(server.id) } }
            Button(L("管理")) { desk.go(.server(server.id)) }
            SmallSwitch(label: L("用{name}", ["name": server.name]), isOn: server.isOn) { isOn in desk.attempt { try desk.abilities.outside.setOn(isOn, server: server.id) } }
        }
        .buttonStyle(SoftButtonStyle())
    }
}

/// 右边那个小开关
struct SmallSwitch: View {
    let label: String
    let isOn: Bool
    let change: @MainActor (Bool) -> Void

    var body: some View { Toggle(label, isOn: Binding(get: { isOn }, set: change)).toggleStyle(.switch).controlSize(.small).labelsHidden() }
}

// MARK: 做法

private struct SkillRow: View {
    let skill: Skill
    let desk: AbilityDesk

    var body: some View {
        HStack(spacing: 10) {
            SkillTitle(name: skill.name, summary: skill.summary, tags: [], hasScripts: skill.hasScripts)
            Spacer(minLength: 0)
            Button(L("看看")) { desk.go(.skill(skill.name)) }.buttonStyle(SoftButtonStyle())
            SmallSwitch(label: L("用{name}", ["name": skill.name]), isOn: skill.isOn) { isOn in desk.attempt { try desk.abilities.shelf.setOn(isOn, skill.name) } }
        }
    }
}

private struct SkillTitle: View {
    let name: String
    let summary: String
    let tags: [String]
    let hasScripts: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(name).font(Theme.font(13, .medium)).lineLimit(1)
                ForEach(tags, id: \.self) { Tag(text: $0) }
                if hasScripts { Tag(text: L("脚本她跑不了"), isStrong: true) }
            }
            Text(summary).font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(2).help(summary)
        }
    }
}

private struct ShelfPage: View {
    let desk: AbilityDesk

    private var taught: Set<String> { Set(desk.abilities.shelf.skills.map(\.name)) }

    var body: some View {
        VStack(spacing: 0) {
            SettingsPage(title: L("挑几样教给她"), summary: L("会复制一份过来，原来的文件不动。以后那边改了，这边不会跟着变。"), back: .init(title: L("本事")) { desk.go(.list) }) {
                if let found = desk.found {
                    SettingsGroup(title: "") {
                        ForEach(found) { row($0, isTaught: taught.contains($0.name)) }
                        if found.isEmpty { Text(L("没找到。Claude Code、Codex 的 skills 文件夹里还没有东西")).font(Theme.font(12)).foregroundStyle(Theme.faint) }
                    }
                } else { ProgressView().controlSize(.small).frame(maxWidth: .infinity).padding(.top, 40) }
            }
            SettingsFooter(notice: desk.problem.map { .init(text: $0, isError: true) }) {
                Button(L("算了")) { desk.go(.list) }
                Spacer()
                Button(desk.wanted.isEmpty ? L("教给她") : L("教这 {count} 样", ["count": "\(desk.wanted.count)"])) { desk.teachWanted() }
                    .buttonStyle(PrimaryButtonStyle(size: 12))
                    .disabled(desk.wanted.isEmpty)
            }
        }
    }

    private func row(_ skill: SkillShelf.Found, isTaught: Bool) -> some View {
        Toggle(isOn: Binding(get: { isTaught || desk.wanted.contains(skill.name) }, set: { if $0 { desk.wanted.insert(skill.name) } else { desk.wanted.remove(skill.name) } })) {
            HStack {
                SkillTitle(name: skill.name, summary: isTaught ? L("已经教过了") : skill.summary, tags: [skill.from], hasScripts: skill.hasScripts)
                Spacer(minLength: 0)
            }
            .padding(.leading, 4)
            .contentShape(Rectangle())
        }
        .toggleStyle(.checkbox)
        .disabled(isTaught)
    }
}

private struct SkillPage: View {
    let desk: AbilityDesk
    let skill: Skill?
    @State private var isConfirming = false

    var body: some View {
        SettingsPage(title: skill?.name ?? "", summary: skill?.summary ?? "", back: .init(title: L("本事")) { desk.go(.list) }) {
            if let skill {
                SettingsGroup(title: L("她会照着这个做")) {
                    ScrollView {
                        Text((try? desk.abilities.shelf.body(of: skill.name)) ?? "").font(Theme.font(12)).lineSpacing(3).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).slimScroller()
                    }
                    .frame(maxHeight: 330)
                    .fixedSize(horizontal: false, vertical: true)
                }
                if skill.hasScripts { RiskNote(text: L("里面有要运行的脚本，她跑不了，用到那一步会照实告诉你。")) }
                Problem(text: desk.problem)
                Button(L("不要了"), role: .destructive) { isConfirming = true }.buttonStyle(SoftButtonStyle(size: 12))
                    .confirmationDialog(L("不要「{name}」了？只删这边的副本，原来的文件不动。", ["name": skill.name]), isPresented: $isConfirming) { Button(L("不要了"), role: .destructive) { desk.forget(skill.name) } }
            }
        }
    }
}
