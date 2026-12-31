import Foundation
import Observation
import PetCore

/// 长期记忆：聊天攒多了请模型整理一次，你也可以让她记住或忘掉，或在设置里直接改。
@MainActor
@Observable
final class MemoryKeeper {
    /// 聊完安静这么久才整理，免得话说一半就记
    private static let quietSeconds: Double = 180
    private static let retrySeconds: Double = 1800

    private(set) var book = MemoryBook()
    private(set) var isTidying = false
    @ObservationIgnored private(set) var lastFailure: String?
    /// 自动整理改了东西时告诉你一声
    @ObservationIgnored var onTidied: ((String) -> Void)?
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let task: ModelTask
    @ObservationIgnored private var retryAt = Date.distantPast
    /// 读坏了就不写，免得把还能救的文件冲掉
    @ObservationIgnored private var isReadable = true

    init(paths: PetPaths) {
        file = paths.memory
        task = ModelTask(paths: paths)
    }

    func load() {
        do {
            book = try MemoryBook.load(from: file)
            isReadable = true
        } catch {
            isReadable = false
            Log.note("记忆读取失败：\(error)")
        }
    }

    func stop() {
        task.stop()
        isTidying = false
    }

    /// 你在设置里亲手改的：正在进行的整理作废，免得把旧的写回来。
    func edit(_ edit: (MemoryBook) -> MemoryBook) throws {
        stop()
        try change(edit)
    }

    func change(_ edit: (MemoryBook) -> MemoryBook) throws {
        guard isReadable else { throw ToolError(L("记忆文件读不出来，先检查一下 {file}", ["file": file.lastPathComponent])) }
        let next = edit(book)
        guard next != book else { return }
        try next.save(to: file)
        book = next
    }

    /// 每秒一次；`isNight` 为真时有新话就整理，不等攒够。
    func everySecond(now: Date, character: String, history: ChatHistory, me: UserProfile, brain: BrainConfig, isNight: Bool) {
        guard isReadable, !isTidying, now >= retryAt, let last = history.messages.last?.date, now.timeIntervalSince(last) >= Self.quietSeconds else { return }
        let fresh = MemoryPrompt.fresh(history, for: character, in: book)
        guard fresh.count >= (isNight ? 1 : MemoryPrompt.worthTidying) else { return }
        tidy(fresh, character: character, until: last, me: me, brain: brain, now: now)
    }

    private func tidy(_ messages: [ChatMessage], character: String, until: Date, me: UserProfile, brain: BrainConfig, now: Date) {
        isTidying = true
        task.ask(MemoryPrompt.material(messages, book: book, me: me, now: now), system: MemoryPrompt.system, brain: brain) { [weak self] result in
            guard let self else { return }
            isTidying = false
            do {
                let reply = try result.get()
                // 整理期间你可能改过，以最新的为准再套用
                guard let next = MemoryPrompt.applying(reply, to: book, at: now) else { throw ToolError("整理结果读不懂") }
                let news = next.changes(since: book)
                try change { _ in next.tidied(character, until: until) }
                if let news { onTidied?(news) }
            } catch {
                Log.note("记忆没整理成，稍后再试：\(error.localizedDescription)")
                lastFailure = error.localizedDescription
                retryAt = Date().addingTimeInterval(Self.retrySeconds)
            }
        }
    }

    func preview(_ book: MemoryBook) { self.book = book }
}
