import AppKit
import PetCore
import SwiftUI

extension View {
    /// 聊天气泡：靠说话人那侧的下角收小，像从那边说出来的
    func chatBubble(_ role: ChatMessage.Role) -> some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: 14, bottomLeadingRadius: role == .pet ? 5 : 14, bottomTrailingRadius: role == .user ? 5 : 14, topTrailingRadius: 14, style: .continuous)
        return padding(.horizontal, 11)
            .padding(.vertical, 7)
            .background {
                Group { if role == .user { shape.fill(Theme.mineFill) } else { shape.fill(Theme.raised) } }
                    .shadow(color: Theme.ink.opacity(0.10), radius: 2, y: 1)
            }
            .overlay(shape.strokeBorder(Theme.ink.opacity(role == .user ? 0.05 : 0.08), lineWidth: 0.75))
    }
}

struct MessageRow: View {
    let role: ChatMessage.Role
    let text: String
    /// 还在往外说的不给复制
    var isFinished = true
    @State private var isHovered = false
    @State private var isCopied = false

    var body: some View {
        HStack(alignment: .bottom, spacing: 3) {
            if role == .user { Spacer(minLength: 44) }
            Text(ChatLinks.linked(text))
                .font(Theme.font(13))
                .lineSpacing(2)
                .foregroundStyle(Theme.ink)
                .tint(Theme.deep)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .chatBubble(role)
            if role == .pet {
                IconButton(symbol: isCopied ? "checkmark" : "doc.on.doc", label: isCopied ? L("复制好了") : L("复制这句"), side: 22, action: copy)
                    .opacity(isFinished && (isHovered || isCopied) ? 1 : 0)
                Spacer(minLength: 16)
            }
        }
        .onPointer { isHovered = $0 }
    }

    private func copy() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        isCopied = true
        Task {
            try? await Task.sleep(for: .seconds(1.2))
            isCopied = false
        }
    }
}

/// 程序留的记录，居中一条小字，和她说的话分开
struct NoteRow: View {
    let text: String

    var body: some View {
        Text(text)
            .font(Theme.font(11))
            .foregroundStyle(Theme.faint)
            .multilineTextAlignment(.center)
            .textSelection(.enabled)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .sunken(11)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 1)
    }
}

/// 还没聊过：打个招呼，给几句现成的开场白。
struct EmptyChat: View {
    let controller: PetController

    private var openers: [String] { [L("陪我闲聊两句"), L("今天有点累"), controller.config.tools ? L("25 分钟后叫我歇会儿") : L("讲个冷笑话")] }

    private var greeting: String {
        let name = controller.config.me.name
        return name.isEmpty ? L("想到什么说什么，吐槽也行。") : L("{name}，想到什么说什么，吐槽也行。", ["name": name])
    }

    var body: some View {
        VStack(spacing: 10) {
            Avatar(image: controller.avatar, side: 76)
            Text(greeting).font(Theme.font(13, .medium)).foregroundStyle(Theme.ink).multilineTextAlignment(.center)
            // 放着附件时不给，免得一点就把文件也带出去
            if controller.desk.peek == nil {
                VStack(spacing: 7) {
                    ForEach(openers, id: \.self) { line in Button(line) { controller.send(line) }.buttonStyle(SoftButtonStyle(size: 12)).disabled(controller.desk.isBusy) }
                }
                .padding(.top, 2)
            }
            Text(L("右键点她可以换人、换衣服")).font(Theme.font(11)).foregroundStyle(Theme.faint)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 22)
    }
}

/// 出错或小提醒，带上能做的下一步
struct NoticeCard: View {
    let notice: ChatNotice
    let controller: PetController

    private var color: Color { notice.isError ? Theme.danger : Theme.deep }

    private func openScreenSettings() {
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") else { return }
        NSWorkspace.shared.open(url)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 7) {
                Image(systemName: notice.isError ? "exclamationmark.circle.fill" : "info.circle.fill").font(.system(size: 13)).foregroundStyle(color).padding(.top, 1)
                Text(notice.text)
                    .font(Theme.font(12))
                    .foregroundStyle(Theme.ink)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                IconButton(symbol: "xmark", label: L("知道了"), side: 20) { controller.dismissNotice() }
            }
            if !notice.actions.isEmpty {
                HStack(spacing: 8) {
                    if notice.actions.contains(.retry) { Button(L("再试一次")) { controller.retry() }.buttonStyle(PrimaryButtonStyle()) }
                    if notice.actions.contains(.settings) { Button(L("打开设置")) { controller.onOpenSettings?() }.buttonStyle(SoftButtonStyle()) }
                    if notice.actions.contains(.screenAccess) { Button(L("打开系统设置")) { openScreenSettings() }.buttonStyle(PrimaryButtonStyle()) }
                }
                .padding(.leading, 20)
            }
        }
        .padding(.leading, 10)
        .padding([.vertical, .trailing], 8)
        .background(RoundedRectangle(cornerRadius: 13, style: .continuous).fill(color.opacity(0.07)))
        .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(color.opacity(0.22), lineWidth: 0.75))
    }
}

/// 发送前的预览：看清楚要发什么，不想发就去掉。
struct PeekPreview: View {
    let peek: Peek
    let controller: PetController

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            content
                .frame(maxWidth: .infinity, maxHeight: 130)
                .sunken(12)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(alignment: .topTrailing) { dropButton }
            HStack(spacing: 6) {
                Image(systemName: peek.scope == nil ? "doc.text" : "macwindow").font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.deep)
                VStack(alignment: .leading, spacing: 1) {
                    Text(peek.label).font(Theme.font(11, .semibold)).truncationMode(.middle)
                    if let note = peek.note { Text(note).font(Theme.font(10)).foregroundStyle(Theme.faint) }
                }
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
                Spacer(minLength: 0)
                if let scope = peek.scope {
                    Button(scope == .window ? L("改拍整屏") : L("只拍窗口")) { controller.takePeek(scope == .window ? .screen : .window) }
                        .buttonStyle(SoftButtonStyle())
                        .disabled(controller.desk.isBusy)
                }
            }
            .padding(.horizontal, 5)
            if let warning = peek.warning {
                Label(warning, systemImage: "exclamationmark.triangle.fill").font(Theme.font(11, .semibold)).foregroundStyle(Theme.danger).padding(.leading, 5)
            }
        }
        .padding([.horizontal, .top], 2)
    }

    private var dropButton: some View {
        Button { controller.dropPeek() } label: {
            HStack(spacing: 3) {
                Image(systemName: "xmark").font(.system(size: 8, weight: .heavy))
                Text(L("不发了")).font(Theme.font(10, .semibold))
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 8)
            .frame(height: 20)
            .background(Capsule().fill(Theme.ink.opacity(0.72)))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .padding(6)
    }

    @ViewBuilder private var content: some View {
        if let image = peek.image {
            Image(decorative: image, scale: 1).resizable().interpolation(.high).scaledToFit()
        } else {
            Text((peek.text ?? "").prefix(300))
                .font(.system(size: 10, design: .monospaced))
                .foregroundStyle(Theme.ink.opacity(0.85))
                .lineLimit(7)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(8)
                .padding(.top, 14)
        }
    }
}

/// 她想做一件有影响的事，先问你。聊天时和在后台办事时都用这一张。
struct AskCard: View {
    let question: ToolQuestion
    let name: String
    /// 是办哪件交代的事时要做的；聊天里没有
    var task: HandedTask?
    let onAnswer: (_ isAllowed: Bool, _ isAlways: Bool) -> Void
    /// 点过了，等它送到，别点两下
    @State private var isAnswered = false
    @State private var shownAt = Date()

    private func answer(_ isAllowed: Bool, isAlways: Bool = false) {
        // 后台的卡片一张接一张，刚换上来的先点不动，免得连点两下把没看过的也同意了
        guard !isAnswered, task == nil || Date().timeIntervalSince(shownAt) > 0.6 else { return }
        isAnswered = true
        onAnswer(isAllowed, isAlways)
        // 没送到的话卡片还在，过一会儿能再点
        Task {
            try? await Task.sleep(for: .seconds(3))
            isAnswered = false
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            if let task { Text(question.look.from ?? L("在后台办「{title}」", ["title": task.title])).font(Theme.font(11, .medium)).foregroundStyle(Theme.faint).lineLimit(1).padding(.bottom, -4) }
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Image(systemName: question.look.isClock ? "clock.fill" : "hand.raised.fill").font(.system(size: 12)).foregroundStyle(Theme.deep)
                Text(L("{name}想{action}", ["name": name, "action": question.title])).font(Theme.font(13, .bold)).fixedSize(horizontal: false, vertical: true)
            }
            if let to = question.to { Text(to).font(Theme.font(11.5)).foregroundStyle(Theme.faint).textSelection(.enabled).fixedSize(horizontal: false, vertical: true).padding(.top, -4) }
            ScrollView {
                content
                    .font(Theme.font(12))
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(9)
                    .slimScroller()
            }
            .frame(maxHeight: question.look.rows.isEmpty ? 130 : 200)
            .fixedSize(horizontal: false, vertical: true)
            .sunken()
            if let note = question.lengthNote {
                Label(note, systemImage: "arrow.down").font(Theme.font(11, .semibold)).foregroundStyle(Theme.danger)
            }
            if task?.ask?.isAgain == true {
                Label(L("上次正好断在这一步，可能已经做过了。先去看一眼，没做过再让她做"), systemImage: "exclamationmark.triangle.fill").font(Theme.font(11, .semibold)).foregroundStyle(Theme.danger).fixedSize(horizontal: false, vertical: true)
            }
            // 故意不设回车键：你正打着字时弹出来，不能一按就同意了
            ViewThatFits(in: .horizontal) {
                buttons(size: 12)
                buttons(size: 11)
                buttons(size: 10)
            }
        }
        .foregroundStyle(Theme.ink)
        .padding(12)
        .raisedCard(16, stroke: Theme.accent.opacity(0.45))
    }
}

extension AskCard {
    /// 有几行的排成表，看得更清楚；写的和 `detail` 是同一份
    @ViewBuilder private var content: some View {
        if question.look.rows.isEmpty { Text(question.detail) } else {
            Grid(alignment: .topLeading, horizontalSpacing: 11, verticalSpacing: 6) {
                ForEach(Array(question.look.rows.enumerated()), id: \.offset) { _, row in
                    GridRow {
                        Text(row.name).foregroundStyle(Theme.faint).fixedSize()
                        VStack(alignment: .leading, spacing: 1) {
                            Text(row.text).fixedSize(horizontal: false, vertical: true)
                            if !row.more.isEmpty { Text(row.more).font(Theme.font(11)).foregroundStyle(Theme.faint).fixedSize(horizontal: false, vertical: true) }
                        }
                    }
                }
            }
        }
    }

    /// 有的语言字多，一行放不下就用小一号的
    private func buttons(size: CGFloat) -> some View {
        HStack(spacing: question.canAlways ? 5 : 8) {
            if !question.canAlways { Spacer(minLength: 0) }
            Button(question.look.no ?? L("不用")) { answer(false) }.buttonStyle(SoftButtonStyle(size: size))
            if question.canAlways {
                Spacer(minLength: 0)
                Button(L("以后都行")) { answer(true, isAlways: true) }.buttonStyle(SoftButtonStyle(size: size)).help(L("这个工具以后不再问，在「设置 → 本事」里能改回来"))
            }
            Button(question.look.yes ?? L("好，去吧")) { answer(true) }.buttonStyle(PrimaryButtonStyle(size: size))
        }
        .lineLimit(1)
    }
}

/// 清空前再问一次；聊天窗和右键菜单共用。
@MainActor
enum ClearHistoryPrompt {
    static func run(_ controller: PetController) {
        let alert = NSAlert()
        alert.messageText = L("清空和{name}的聊天记录？", ["name": controller.sheet.name])
        alert.informativeText = L("她会忘掉你们聊过的事，不能恢复。长期记忆和日记会留着，分别在设置和日记本里删。")
        alert.addButton(withTitle: L("清空"))
        alert.addButton(withTitle: L("取消"))
        alert.buttons.first?.hasDestructiveAction = true
        NSApp.activate()
        if alert.runModal() == .alertFirstButtonReturn { controller.clearHistory() }
    }
}
