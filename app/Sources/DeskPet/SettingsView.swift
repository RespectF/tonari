import PetCore
import SwiftUI

struct SettingsView: View {
    static let windowSize = CGSize(width: 760, height: 660)

    @State var model: SettingsModel
    @State private var tab = Tab.character

    enum Tab: CaseIterable, Identifiable {
        case character, me, memory, abilities, schedule, habits, work

        var id: Self { self }
        var title: String {
            switch self {
            case .character: L("角色和模型")
            case .me: L("关于我")
            case .memory: L("长期记忆")
            case .abilities: L("本事")
            case .schedule: L("定时")
            case .habits: L("日常")
            case .work: L("工作提醒")
            }
        }
        var symbol: String {
            switch self {
            case .character: "person.crop.circle"
            case .me: "person.text.rectangle"
            case .memory: "text.book.closed"
            case .abilities: "sparkles"
            case .schedule: "clock"
            case .habits: "sun.max"
            case .work: "bell.badge"
            }
        }
    }

    init(model: SettingsModel, tab: Tab = .character) {
        _model = State(initialValue: model)
        _tab = State(initialValue: tab)
    }

    var body: some View {
        HStack(spacing: 0) {
            sidebar
            Rectangle().fill(Theme.hairline).frame(width: 0.75)
            Group {
                switch tab {
                case .character: CharacterSettings(model: model)
                case .me: ProfileSettings(model: model)
                case .memory: MemorySettings(model: model)
                case .abilities: AbilitySettings(model: model)
                case .schedule: ScheduleSettings(model: model)
                case .habits: HabitSettings(model: model)
                case .work: WorkSettings(model: model)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .foregroundStyle(Theme.ink)
        .tint(Theme.accent)
        .background { Paper() }
        // 换了人，主色跟着变；换了语言，字都要变。整页重画
        .id("\(model.controller.config.character) \(model.controller.language.rawValue)")
        .onChange(of: model.controller.language) { model.languageChanged() }
        .frame(width: Self.windowSize.width, height: Self.windowSize.height)
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 10) {
                Avatar(image: model.controller.avatar, side: 42)
                VStack(alignment: .leading, spacing: 1) {
                    Text(model.controller.sheet.name).font(Theme.font(14, .bold)).lineLimit(1)
                    Text(L("现在在桌面上")).font(Theme.font(11)).foregroundStyle(Theme.faint)
                }
            }
            .padding(.leading, 6)
            .padding(.bottom, 16)
            ForEach(Tab.allCases) { item in SidebarRow(item: item, isSelected: item == tab) {
                tab = item
                model.dismissNotice()
                // 点左边总是回到清单
                model.abilities.go(.list)
                model.schedule.goBack()
            } }
            Spacer()
            Text(L("邻桌") + " " + (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")).font(Theme.font(11)).foregroundStyle(Theme.faint).padding(.leading, 10)
        }
        // 上面留给红黄绿三个按钮
        .padding(.top, 50)
        .padding([.horizontal, .bottom], 12)
        .frame(width: 176, alignment: .leading)
        .frame(maxHeight: .infinity)
        .background(LinearGradient(colors: [Theme.wash.opacity(0.6), Theme.wash.opacity(0.25)], startPoint: .top, endPoint: .bottom))
    }
}

private struct SidebarRow: View {
    let item: SettingsView.Tab
    let isSelected: Bool
    let action: () -> Void
    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 9) {
                Image(systemName: item.symbol).font(.system(size: 13, weight: .semibold)).foregroundStyle(isSelected ? Theme.deep : Theme.faint).frame(width: 18)
                Text(item.title).font(Theme.font(13, isSelected ? .bold : .medium)).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 9)
            .padding(.vertical, 8)
            .background {
                if isSelected { Color.clear.raisedCard(10) } else { RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.ink.opacity(isHovered ? 0.05 : 0)) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onPointer { isHovered = $0 }
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
