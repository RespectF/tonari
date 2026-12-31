import Foundation
import Observation
import PetCore

/// 惦记清单：聊天里记下的事，到了时候请模型用她的口吻问一句。
@MainActor
@Observable
final class CareKeeper {
    private(set) var book = FollowUpBook()
    /// 她开口问的那句话
    @ObservationIgnored var onAsk: ((String) -> Void)?
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let task: ModelTask
    /// 读坏了或存不上就不再动它，免得冲掉原来的，或者反复问同一句
    @ObservationIgnored private var isUsable = true
    /// 写好了、等你有空再说的话
    @ObservationIgnored private var ready: (item: FollowUp, text: String)?

    init(paths: PetPaths) {
        file = paths.followUps
        task = ModelTask(paths: paths)
    }

    var isAsking: Bool { task.isRunning }

    func load() {
        do {
            book = try FollowUpBook.load(from: file).pruned(at: Date())
        } catch {
            isUsable = false
            Log.note("惦记清单读取失败：\(error)")
        }
    }

    func stop() {
        task.stop()
        ready = nil
    }

    func add(_ about: String, day: String, hour: Int, now: Date) throws -> FollowUp {
        let step = try book.pruned(at: now).adding(about, day: day, hour: hour, now: now)
        try save(step.book)
        return step.item
    }

    func remove(_ id: Int) throws { try save(book.removing(id)) }

    /// 只在你有空、她能开口时调用。话写好时你可能已经在忙，所以先存着，下次有空再说。
    func askIfDue(now: Date, sheet: CharacterSheet, me: UserProfile, memories: [String]) {
        guard isUsable, !isAsking else { return }
        dropStale(now: now)
        if let line = ready, book.items.contains(line.item) { return say(line, now: now) }
        ready = nil
        guard let item = book.due(at: now) else { return }
        task.ask(FollowUpPrompt.material(item, memories: memories, me: me, now: now), system: FollowUpPrompt.system(sheet), brain: sheet.brain) { [weak self] result in
            if case let .failure(error) = result { Log.note("惦记的话没写成，用备用的：\(error.localizedDescription)") }
            self?.ready = (item, (try? result.get()).flatMap(FollowUpPrompt.accept) ?? FollowUpPrompt.fallback(item))
        }
    }

    private func say(_ line: (item: FollowUp, text: String), now: Date) {
        ready = nil
        do { try save(book.asked(line.item.id, at: now)) } catch {
            // 存不上就不再问，免得每秒都重复同一句
            isUsable = false
            Log.note("惦记清单保存失败：\(error)")
        }
        onAsk?(line.text)
    }

    /// 错过太久的不再问，也别留在清单里
    private func dropStale(now: Date) {
        let next = book.pruned(at: now)
        guard next != book else { return }
        do { try save(next) } catch { Log.note("惦记清单保存失败：\(error)") }
    }

    private func save(_ next: FollowUpBook) throws {
        guard isUsable else { throw ToolError(L("惦记清单读不出来，先检查一下 {file}", ["file": file.lastPathComponent])) }
        try next.save(to: file)
        book = next
    }

    func preview(_ book: FollowUpBook) { self.book = book }
}
