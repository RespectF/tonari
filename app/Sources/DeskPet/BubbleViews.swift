import PetCore
import SwiftUI

/// 气泡窗口里的内容。显示哪种由外面定，收起时才能带着内容慢慢淡出。
struct BubbleRoot: View {
    static let windowSize = CGSize(width: 372, height: 500)

    let mode: BubbleMode
    let controller: PetController
    var anchor = BubbleAnchor()

    var body: some View {
        Group {
            switch mode {
            case .hidden: EmptyView()
            case let .speech(note): SpeechView(note: note, anchor: anchor, controller: controller)
            case .diary: DiaryView(controller: controller).frame(width: Self.windowSize.width, height: Self.windowSize.height)
            case .chat: ChatView(controller: controller).frame(width: Self.windowSize.width, height: Self.windowSize.height)
            }
        }
        // 换了语言，整个重画
        .id(controller.language)
    }
}

/// 聊天窗和日记本共用的标题栏
struct BubbleHeader<Buttons: View>: View {
    let avatar: CGImage?
    let title: String
    let subtitle: String
    @ViewBuilder let buttons: Buttons

    var body: some View {
        HStack(spacing: 10) {
            Avatar(image: avatar, side: 36)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(Theme.font(14, .bold)).foregroundStyle(Theme.ink)
                Text(subtitle)
                    .font(Theme.font(11))
                    .foregroundStyle(Theme.faint)
                    .truncationMode(.tail)
                    .contentTransition(.opacity)
                    .animation(.easeOut(duration: 0.2), value: subtitle)
            }
            .lineLimit(1)
            Spacer(minLength: 0)
            HStack(spacing: 2) { buttons }
        }
        .padding(.leading, 14)
        .padding(.trailing, 10)
        .padding(.vertical, 10)
        .background(LinearGradient(colors: [Theme.wash.opacity(0.75), Theme.wash.opacity(0.12)], startPoint: .top, endPoint: .bottom))
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.hairline).frame(height: 0.75) }
    }
}

struct ChatView: View {
    @Bindable var controller: PetController
    @FocusState private var isInputFocused: Bool
    @State private var isDropping = false
    /// 打 `/` 挑做法时，选中第几个
    @State private var chosen = 0

    private var choices: [Skill]? { controller.config.tools ? SkillPicker.choices(for: controller.typed, in: controller.abilities.callable) : nil }
    /// 一样都没教过时，只在刚打出 `/` 时提一句
    private var showsPicker: Bool { choices.map { !$0.isEmpty || (controller.typed == "/" && controller.abilities.callable.isEmpty) } ?? false }

    var body: some View {
        VStack(spacing: 0) {
            header
            messages
            if !controller.tasks.tasks.isEmpty { TaskStrip(tasks: controller.tasks.tasks, controller: controller).padding(.horizontal, 12).padding(.bottom, 6) }
            if showsPicker { SkillPicker(choices: choices ?? [], chosen: chosen, onTeach: { controller.onOpenSettings?() }, onPick: pick).padding(.horizontal, 12).padding(.bottom, 6) }
            composer
        }
        .overlay { if isDropping { dropHint } }
        .floatingPaper(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .onAppear { isInputFocused = true }
        .dropDestination(for: URL.self) { urls, _ in
            controller.take(urls.filter(\.isFileURL).map(DroppedItem.file))
            return true
        } isTargeted: { isDropping = $0 }
        .onExitCommand { controller.closeBubble() }
    }

    private var header: some View {
        BubbleHeader(avatar: controller.avatar, title: controller.sheet.name, subtitle: controller.statusLine) {
            IconButton(symbol: "book.closed", label: controller.diary.hasUnread ? L("看她的日记，有新的一篇") : L("看她的日记")) { controller.openDiary() }
                .overlay(alignment: .topTrailing) {
                    if controller.diary.hasUnread { Circle().fill(Theme.danger).frame(width: 6, height: 6).padding(4).allowsHitTesting(false) }
                }
            Menu {
                Button(L("角色、模型和记忆…"), systemImage: "slider.horizontal.3") { controller.onOpenSettings?() }
                Button(L("清空聊天记录…"), systemImage: "trash", role: .destructive) { ClearHistoryPrompt.run(controller) }.disabled(controller.history.messages.isEmpty)
            } label: { Image(systemName: "ellipsis") }
                .menuStyle(.button)
                .buttonStyle(IconButtonStyle())
                .menuIndicator(.hidden)
                .fixedSize()
                .help(L("更多"))
                .accessibilityLabel(L("更多"))
            IconButton(symbol: "xmark", label: L("收起聊天")) { controller.closeBubble() }
        }
    }

    private var messages: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 7) {
                if controller.history.messages.isEmpty, !controller.isReplying { EmptyChat(controller: controller) }
                ForEach(ChatTimeline.rows(controller.history.messages.suffix(60), now: Date())) { row in
                    switch row {
                    case let .time(_, label): Text(label).font(Theme.font(10, .medium)).foregroundStyle(Theme.ink.opacity(0.62)).frame(maxWidth: .infinity).padding(.top, 5)
                    case let .message(message): if let trace = message.trace { TraceRow(text: message.text, trace: trace) } else if message.isNote { NoteRow(text: message.text) } else { MessageRow(role: message.role, text: SharedFile.shown(message.text)) }
                    }
                }
                if controller.isReplying, controller.ask == nil { replying }
                if let ask = controller.ask { AskCard(question: ask.question, name: controller.sheet.name) { controller.answer($0, to: ask, isAlways: $1) }.id(ask.id) }
                // 一次只放一张，点完再出下一张
                if let task = controller.tasks.tasks.first(where: { $0.ask != nil }), let ask = task.ask {
                    AskCard(question: ask.question, name: controller.sheet.name, task: task) { controller.tasks.answer($0, to: task, isAlways: $1) }.id(ask.id)
                }
                if let notice = controller.notice { NoticeCard(notice: notice, controller: controller) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .slimScroller()
        }
        .defaultScrollAnchor(.bottom)
        .defaultScrollAnchor(.top, for: .alignment)
        .mask(LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.02), .init(color: .black, location: 0.97), .init(color: .clear, location: 1)],
                             startPoint: .top, endPoint: .bottom))
    }

    @ViewBuilder private var replying: some View {
        if let activity = controller.activity {
            HStack(spacing: 6) {
                ProgressView().controlSize(.mini)
                Text(activity).font(Theme.font(11, .medium)).foregroundStyle(Theme.faint)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .sunken(12)
        } else if controller.draft.isEmpty {
            ThinkingDots().chatBubble(.pet)
        } else {
            MessageRow(role: .pet, text: controller.draft, isFinished: false)
        }
    }

    // MARK: 输入

    private var composer: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let peek = controller.desk.peek { PeekPreview(peek: peek, controller: controller) }
            inputRow
        }
        .onChange(of: controller.typed) { chosen = 0 }
        .padding(5)
        .raisedCard(19, style: .circular, stroke: isInputFocused ? Theme.accent.opacity(0.65) : Theme.ink.opacity(0.14))
        .animation(.easeOut(duration: 0.15), value: isInputFocused)
        .padding(.horizontal, 12)
        .padding(.bottom, 12)
        .padding(.top, 2)
    }

    private var inputRow: some View {
        HStack(alignment: .bottom, spacing: 5) {
            HStack(spacing: 0) {
                IconButton(symbol: "eye", label: L("看一眼：给{name}看当前窗口，发送前你能先预览", ["name": controller.sheet.name]), side: 28) { controller.takePeek(.window) }
                IconButton(symbol: "paperclip", label: L("给{name}看文件，也可以直接拖到她身上", ["name": controller.sheet.name]), side: 28) { controller.chooseFile() }
            }
            .disabled(controller.desk.isBusy || controller.isReplying)
            TextField("", text: $controller.typed, prompt: Text(prompt).foregroundStyle(Theme.ink.opacity(0.55)), axis: .vertical)
                .textFieldStyle(.plain)
                .font(Theme.font(13))
                .foregroundStyle(Theme.ink)
                .tint(Theme.accent)
                .lineLimit(1...5)
                .focused($isInputFocused)
                .onSubmit { if let skill = highlighted { pick(skill) } else { submit() } }
                .onKeyPress(keys: [.upArrow, .downArrow, .tab], phases: [.down, .repeat], action: pickerKey)
                .onKeyPress(.return, phases: .down) { press in
                    guard press.modifiers.contains(.shift) else { return .ignored }
                    NSApp.sendAction(#selector(NSResponder.insertNewlineIgnoringFieldEditor(_:)), to: nil, from: nil)
                    return .handled
                }
                .padding(.vertical, 6)
            sendButton
        }
    }

    private var prompt: String { controller.desk.peek == nil ? L("跟{name}说点什么", ["name": controller.sheet.name]) : L("想问什么？直接发也行") }

    /// 她说话的时候变成停止
    private var sendButton: some View {
        Button { if controller.isReplying { controller.stopReply() } else { submit() } } label: {
            Image(systemName: controller.isReplying ? "stop.fill" : "arrow.up")
                .font(.system(size: controller.isReplying ? 10 : 13, weight: .heavy))
                .foregroundStyle(isLit ? .white : Theme.ink.opacity(0.45))
                .frame(width: 28, height: 28)
                .background { if isLit { Circle().fill(Theme.primary) } else { Circle().fill(Theme.ink.opacity(0.08)) } }
                .shadow(color: Theme.ink.opacity(isLit ? 0.25 : 0), radius: 2, y: 1)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .disabled(!isLit)
        .help(controller.isReplying ? L("别说了") : L("发送（回车），换行按 Shift + 回车"))
        .accessibilityLabel(controller.isReplying ? L("停止回复") : L("发送"))
    }

    private var isLit: Bool { controller.isReplying || canSend }

    private var canSend: Bool {
        !controller.isReplying && !controller.desk.isBusy && (controller.desk.peek != nil || !controller.typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    private var highlighted: Skill? { choices.flatMap { $0.indices.contains(chosen) ? $0[chosen] : nil } }

    private func pick(_ skill: Skill) {
        controller.typed = "/\(skill.name) "
        isInputFocused = true
    }

    /// 挑做法时的按键；拼音还没选好字时不抢
    private func pickerKey(_ press: KeyPress) -> KeyPress.Result {
        guard let choices, !choices.isEmpty, (NSApp.keyWindow?.firstResponder as? NSTextView)?.hasMarkedText() != true else { return .ignored }
        switch press.key {
        case .upArrow: chosen = (chosen - 1 + choices.count) % choices.count
        case .downArrow: chosen = (chosen + 1) % choices.count
        default: if let highlighted { pick(highlighted) }
        }
        return .handled
    }

    private func submit() {
        guard canSend else { return }
        let words = controller.typed
        controller.typed = ""
        controller.send(words)
        isInputFocused = true
    }

    private var dropHint: some View {
        VStack(spacing: 8) {
            Image(systemName: "tray.and.arrow.down.fill").font(.system(size: 26))
            Text(L("松手，给{name}看看", ["name": controller.sheet.name])).font(Theme.font(14, .semibold))
        }
        .foregroundStyle(Theme.deep)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.paper.opacity(0.9))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.accent, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5])).padding(10))
        .allowsHitTesting(false)
    }
}
