import AppKit
import Observation
import PetCore

/// 聊天窗里的一条提示：小提醒，或者出错了可以怎么办。
struct ChatNotice: Equatable {
    enum Action: Equatable { case retry, settings, screenAccess }

    let text: String
    var actions: [Action] = []
    var isError = true

    static func tip(_ text: String) -> ChatNotice { ChatNotice(text: text, isError: false) }

    static func failure(_ error: any Error) -> ChatNotice {
        if case PeekError.notAllowed = error { return ChatNotice(text: error.localizedDescription, actions: [.screenAccess], isError: false) }
        return ChatNotice(text: error.localizedDescription)
    }
}

/// 输入框上方那份等你确认的截图或文件：先放着给你看，你点发送才会传出去。
@MainActor
@Observable
final class AttachmentDesk {
    private static let readingTimeout: Duration = .seconds(20)

    private(set) var peek: Peek?
    private(set) var isBusy = false
    @ObservationIgnored var onNotice: ((ChatNotice) -> Void)?
    @ObservationIgnored private let peeker: any Peeking
    /// 每次读文件、截图一个编号；作废后迟到的结果不要
    @ObservationIgnored private var ticket = 0

    init(peeker: any Peeking) { self.peeker = peeker }

    func put(_ next: Peek?) { peek = next }

    /// 放着的丢掉，还在读、还在拍的也不要了。
    func discard() {
        ticket += 1
        (peek, isBusy) = (nil, false)
    }

    /// 拖来或选中的文件，一次看一个。
    func read(_ items: [DroppedItem]) {
        guard let item = items.first, !isBusy else { return }
        // 网络盘、没下载完的云端文件可能一直读不回来
        start(tooLate: L("读了半天还没读完，先复制到本机再给我"), tip: items.count > 1 ? { .tip(L("一次只能看一个，先看「{name}」", ["name": $0.label])) } : nil) {
            try await Task.detached(priority: .userInitiated) { try FileReader.read(item) }.value
        }
    }

    func capture(_ scope: PeekScope, app: FrontApp?) {
        guard !isBusy else { return }
        start(tooLate: L("系统一直没把截图给我，再点一次试试")) { [peeker] in try await peeker.peek(scope, app: app) }
    }

    static func choose(for name: String, then use: @escaping @MainActor (URL) -> Void) {
        let panel = NSOpenPanel()
        panel.message = L("选一个给{name}看的文件，发送前你能先预览", ["name": name])
        panel.allowsMultipleSelection = false
        NSApp.activate()
        panel.begin { answer in
            guard answer == .OK, let url = panel.url else { return }
            MainActor.assumeIsolated { use(url) }
        }
    }

    private func start(tooLate: String, tip: ((Peek) -> ChatNotice)? = nil, _ work: @escaping @MainActor () async throws -> Peek) {
        isBusy = true
        ticket += 1
        let current = ticket
        Task {
            do {
                let next = try await work()
                guard finish(current) else { return }
                peek = next
                if let tip { onNotice?(tip(next)) }
            } catch {
                if finish(current) { onNotice?(.failure(error)) }
            }
        }
        Task {
            try? await Task.sleep(for: Self.readingTimeout)
            if finish(current) { onNotice?(.failure(PeekError.failed(tooLate))) }
        }
    }

    /// 这个编号还作数就收尾；返回 false 说明已经作废或收过尾了
    private func finish(_ current: Int) -> Bool {
        guard current == ticket, isBusy else { return false }
        ticket += 1
        isBusy = false
        return true
    }
}
