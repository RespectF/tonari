import PetCore
import SwiftUI

struct MemorySettings: View {
    let model: SettingsModel
    @State private var text = ""
    @State private var isConfirmingClear = false

    private var book: MemoryBook { model.controller.memory.book }

    var body: some View {
        SettingsPage(title: L("长期记忆"), summary: L("几个角色共用，存在本机，聊天时会发给你当前选的模型。聊得多了或每晚 10 点后自动整理，你也可以直接对她说「记住…」「忘掉…」。")) {
            SettingsGroup(title: "") {
                SettingsToggle(title: L("让她们记住关于我的事"), isOn: Binding(get: { model.controller.config.memory }, set: { isOn in model.change { $0.memory = isOn } }))
            }
            notes
            CareSettings(model: model)
        }
        .confirmationDialog(L("忘掉全部 {count} 条记忆？", ["count": "\(book.notes.count)"]), isPresented: $isConfirmingClear) {
            Button(L("全部忘掉"), role: .destructive) { model.changeMemory { $0.cleared(at: Date()) } }
        } message: { Text(L("不能恢复。聊天记录和日记不受影响。")) }
    }

    private var notes: some View {
        VStack(alignment: .leading, spacing: 8) {
            SettingsGroup(title: book.notes.isEmpty ? L("她们记得的") : L("她们记得的 {count} 件事", ["count": "\(book.notes.count)"])) {
                HStack(spacing: 8) {
                    TextField(L("加一条"), text: $text, prompt: Text(L("加一条，例如：对方不吃香菜"))).paperField().onSubmit(add)
                    if length > MemoryBook.maxLength { Text(L("多了 {count} 字", ["count": "\(length - MemoryBook.maxLength)"])).font(Theme.font(11, .medium)).foregroundStyle(Theme.danger) }
                    Button(L("加上"), action: add).buttonStyle(SoftButtonStyle()).disabled(!canAdd)
                }
                if book.notes.isEmpty { Text(L("还没有记住什么。多聊几句，或者自己写一条。")).font(Theme.font(12)).foregroundStyle(Theme.faint).padding(.vertical, 6) }
                ForEach(book.notes.reversed()) { MemoryRow(note: $0, model: model) }
            }
            HStack(spacing: 8) {
                if let gone = model.forgotten {
                    Text(L("忘掉了「{text}」", ["text": gone.text])).font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(1)
                    Button(L("撤销")) { model.undoForget() }.buttonStyle(SoftButtonStyle())
                }
                if let notice = model.notice, notice.isError { Text(notice.text).font(Theme.font(11)).foregroundStyle(Theme.danger) }
                Spacer(minLength: 0)
                if !book.notes.isEmpty { Button(L("全部忘掉…"), role: .destructive) { isConfirmingClear = true }.buttonStyle(SoftButtonStyle()) }
            }
        }
    }

    private var length: Int { MemoryBook.length(of: text) }
    private var canAdd: Bool { (1...MemoryBook.maxLength).contains(length) }

    private func add() { if canAdd, model.add(text) { text = "" } }
}

/// 点开就能改；按回车或点到别处都算改好了。
private struct MemoryRow: View {
    let note: MemoryNote
    let model: SettingsModel
    @State private var text: String
    @FocusState private var isEditing: Bool

    init(note: MemoryNote, model: SettingsModel) {
        self.note = note
        self.model = model
        _text = State(initialValue: note.text)
    }

    var body: some View {
        HStack(spacing: 10) {
            Circle().fill(Theme.accent.opacity(0.7)).frame(width: 5, height: 5).accessibilityHidden(true)
            TextField(L("记忆"), text: $text, axis: .vertical).textFieldStyle(.plain).font(Theme.font(13)).lineLimit(1...3).focused($isEditing).onSubmit(commit)
            Text(LocalDate.day(note.date)).font(Theme.font(11)).foregroundStyle(Theme.faint)
            IconButton(symbol: "trash", label: L("忘掉这条"), side: 22) { model.forget(note) }
        }
        .onChange(of: isEditing) { if !isEditing { commit() } }
        // 改到一半直接换页，也算改好了
        .onDisappear(perform: commit)
        .onChange(of: note.text) { text = note.text }
    }

    private func commit() {
        guard text != note.text else { return }
        if !model.rewrite(note, as: text) { text = note.text }
    }
}

/// 她惦记着、到时候会主动问的事
private struct CareSettings: View {
    let model: SettingsModel

    private var items: [FollowUp] { model.controller.care.book.items }
    private var note: String {
        L("提到以后的大事，比如「周五要演示」，她会记下来，到时候主动问一次。一天最多问一件，每次用一次模型。") + (model.controller.config.tools ? "" : (Language.current == .en ? " " : "") + L("要先在「日常」里打开「动手帮忙」，她才记得下来。"))
    }

    var body: some View {
        SettingsGroup(title: L("她惦记着的")) {
            SettingsToggle(title: L("惦记我提过的事，事后问一句"), note: note, isOn: Binding(get: { model.controller.config.care }, set: { isOn in model.change { $0.care = isOn } }))
            if items.isEmpty { Text(L("现在没有惦记着的事")).font(Theme.font(12)).foregroundStyle(Theme.faint) }
            ForEach(items) { item in
                HStack(spacing: 10) {
                    Image(systemName: "pin.fill").font(.system(size: 9)).foregroundStyle(Theme.accent).accessibilityHidden(true)
                    Text(item.about).font(Theme.font(13)).lineLimit(2).help(item.about)
                    Spacer(minLength: 0)
                    Text(L("{when}问", ["when": item.when()])).font(Theme.font(11)).foregroundStyle(Theme.faint)
                    IconButton(symbol: "trash", label: L("不用问了：{about}", ["about": item.about]), side: 22) { model.stopCaring(about: item.id) }
                }
            }
        }
    }
}
