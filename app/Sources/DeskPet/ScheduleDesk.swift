import Foundation
import Observation
import PetCore

/// 「定时」那一页的草稿；点了「定下」「保存」才算数。
@MainActor
@Observable
final class ScheduleDesk {
    enum Page: Hashable {
        case list
        /// nil 是新的一件
        case item(String?)
    }

    private(set) var page = Page.list
    private(set) var notice: SettingsModel.Notice?
    /// 正在填的这件
    var form = ScheduleForm(kind: .remind, when: ScheduleWhen(.daily, time: "15:00"), mode: .ask) { didSet { if form.when != oldValue.when { lookAhead() } } }
    private(set) var timing: ScheduleTiming?
    var city = ""
    private(set) var found: PlacesFound?
    private(set) var isFinding = false

    @ObservationIgnored let controller: PetController
    /// 每打开一页算一份新的草稿，之前那份查到一半的城市不往这里填
    @ObservationIgnored private var draft = UUID()
    @ObservationIgnored private var looking: Task<Void, Never>?

    init(controller: PetController) { self.controller = controller }

    var schedule: SchedulePage? { controller.tasks.schedule }
    var editing: SchedulePage.Item? { if case let .item(id?) = page { schedule?.items.first { $0.id == id } } else { nil } }

    // MARK: 翻页

    func goBack() { turn(to: .list) }

    private func turn(to next: Page) {
        draft = UUID()
        (page, notice, found, city, timing, isFinding) = (next, nil, nil, "", nil, false)
        if next != .list { lookAhead() }
    }

    func edit(_ item: SchedulePage.Item) {
        form = item.form
        turn(to: .item(item.id))
    }

    func start(_ kind: ScheduleForm.Kind) { open(ScheduleForm(kind: kind, when: ScheduleWhen(.daily, time: kind == .task ? "09:00" : "15:00"), mode: schedule?.defaultMode ?? .ask)) }
    func start(_ starter: SchedulePage.Starter) { open(ScheduleForm(kind: .task, title: starter.title, brief: starter.brief, when: starter.when, uses: starter.uses, mode: schedule?.defaultMode ?? .ask)) }

    private func open(_ next: ScheduleForm) {
        form = next
        turn(to: .item(nil))
    }

    // MARK: 改

    func flip(_ name: String, isOn: Bool) { form.uses = isOn ? form.uses + [name] : form.uses.filter { $0 != name } }

    /// 改了时间，看看下次是哪天。连着改几下的，只认最后一次
    private func lookAhead() {
        looking?.cancel()
        guard page != .list, let when = try? JSONValue(encoding: form.when) else { return }
        looking = Task {
            guard let next = try? await controller.tasks.arrange("timing", ["when": when]).decoded(ScheduleTiming.self), !Task.isCancelled else { return }
            timing = next
        }
    }

    /// 同名的城市很多，找出来给你挑
    func findCity() async {
        let (wanted, mine) = (city.trimmingCharacters(in: .whitespacesAndNewlines), draft)
        guard !wanted.isEmpty, !isFinding else { return }
        (isFinding, notice) = (true, nil)
        do {
            let next = try await controller.tasks.arrange("places", ["city": .string(wanted)]).decoded(PlacesFound.self)
            guard mine == draft else { return }
            found = next
            // 全是小地方时不替你选，免得一直报着别处的天气
            if next.isSure { form.place = next.places.first } else if !next.places.isEmpty { form.place = nil }
        } catch {
            guard mine == draft else { return }
            notice = .init(text: error.localizedDescription, isError: true)
        }
        isFinding = false
    }

    // MARK: 算数的

    func save() {
        guard case let .item(id) = page, let filled = try? JSONValue(encoding: form) else { return }
        let needsCalendar = form.uses.contains("read_calendar")
        attempt { [controller] in
            try await controller.tasks.arrange("save", ["id": id.map(JSONValue.string) ?? .null, "form": filled])
            // 到点去看时你可能不在，趁现在把系统的授权问好
            if needsCalendar { Task { await controller.runner.askCalendar() } }
        } then: { [weak self] in self?.goBack() }
    }

    func turn(_ item: SchedulePage.Item, isOn: Bool) { attempt { [controller] in try await controller.tasks.arrange("turn", ["id": .string(item.id), "isOn": .bool(isOn)]) } }
    func runNow(_ item: SchedulePage.Item) {
        attempt { [weak self, controller] in
            let isAsking = try await controller.tasks.arrange("run", ["id": .string(item.id)])["isAsking"]?.flag == true
            self?.notice = .init(text: isAsking ? L("这件原来归别的角色，在聊天里点个头就办") : L("去办了，办好会告诉你"))
        }
    }

    func remove(_ item: SchedulePage.Item) { attempt { [controller] in try await controller.tasks.arrange("remove", ["id": .string(item.id)]) } then: { [weak self] in self?.goBack() } }

    private func attempt(_ work: @escaping @MainActor () async throws -> Void, then done: @escaping @MainActor () -> Void = {}) {
        notice = nil
        Task {
            do {
                try await work()
                done()
            } catch { notice = .init(text: error.localizedDescription, isError: true) }
        }
    }

    // MARK: 截图用

    func preview(_ page: Page, form: ScheduleForm? = nil, timing: ScheduleTiming? = nil, city: String = "", found: PlacesFound? = nil) {
        if let form { self.form = form }
        (self.page, self.timing, self.city, self.found) = (page, timing, city, found)
    }
}
