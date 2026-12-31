import PetCore
import SwiftUI

/// 她的日记本，一页一天。
struct DiaryView: View {
    /// 每种语言挑一款系统自带的手写体
    private static let handwritings: [Language: String] = [.zhHant: "Kaiti TC", .en: "Noteworthy", .ja: "Klee"]
    private static let usualHandwriting = "HanziPen SC"
    /// 这台电脑上没装就用原来那款；那款也没有时系统会自己退回默认字体
    private static var handwriting: String {
        handwritings[.current].flatMap { NSFont(name: $0, size: 16) == nil ? nil : $0 } ?? usualHandwriting
    }

    let controller: PetController
    /// 往前翻了几页，0 是最新一篇
    @State private var pagesBack = 0

    private var entries: [DiaryEntry] { controller.diary.entries }
    private var entry: DiaryEntry? { entries.dropLast(pagesBack).last }

    var body: some View {
        VStack(spacing: 0) {
            BubbleHeader(avatar: controller.avatar, title: L("{name}的日记", ["name": controller.sheet.name]), subtitle: entries.isEmpty ? L("还没开始写") : L("写了 {count} 篇", ["count": "\(entries.count)"])) {
                IconButton(symbol: "folder", label: L("在访达里看，删也在那里删")) { controller.revealDiary() }
                IconButton(symbol: "bubble.left", label: L("去聊天")) { controller.openChat() }
                IconButton(symbol: "xmark", label: L("收起日记")) { controller.closeBubble() }.keyboardShortcut(.cancelAction)
            }
            book
            footer
        }
        .foregroundStyle(Theme.ink)
        .floatingPaper(RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    /// 摊开的这一页，底下露出后面几页的边
    private var book: some View {
        page
            .background(NotebookPage())
            .overlay(alignment: .topTrailing) { Bookmark().fill(Theme.primary).frame(width: 13, height: 30).shadow(color: Theme.ink.opacity(0.2), radius: 1, y: 1).padding(.trailing, 18).accessibilityHidden(true) }
            .clipShape(PageShape())
            .shadow(color: Theme.ink.opacity(0.16), radius: 4, y: 2)
            .background { PageShape().fill(Theme.raised).overlay(PageShape().stroke(Theme.hairline)).offset(x: 2, y: 3) }
            .background { PageShape().fill(Theme.raised).overlay(PageShape().stroke(Theme.hairline)).offset(x: 4, y: 6) }
            .padding(.horizontal, 14)
            .padding(.top, 14)
            .padding(.bottom, 10)
    }

    private var page: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let entry {
                    Text(DiaryClock.title(of: entry.day)).font(Theme.font(12, .bold)).foregroundStyle(Theme.deep)
                    Text(entry.text)
                        .font(.custom(Self.handwriting, size: 16))
                        .lineSpacing(7)
                        .textSelection(.enabled)
                } else {
                    Image(systemName: "pencil.and.scribble").font(.system(size: 26, weight: .light)).foregroundStyle(Theme.deep).accessibilityHidden(true)
                    Text(controller.diary.isWriting ? L("正在写第一篇，等一下……") : L("本子还是空的。每晚 22 点写今天的，那会儿电脑关着的话，下次开机补上。"))
                        .font(.custom(Self.handwriting, size: 16))
                        .lineSpacing(7)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, NotebookPage.spine + 14)
            .padding(.trailing, 18)
            .padding(.vertical, 20)
            .slimScroller()
        }
        .id(entry?.day)
        .transition(.opacity)
    }

    private var footer: some View {
        HStack(spacing: 14) {
            turn(by: 1, symbol: "chevron.left", label: L("前一篇"), key: .leftArrow, isPossible: pagesBack + 1 < entries.count)
            Text(entries.isEmpty ? "—" : "\(entries.count - pagesBack) / \(entries.count)").font(Theme.font(11, .medium)).monospacedDigit().foregroundStyle(Theme.faint).frame(minWidth: 44)
            turn(by: -1, symbol: "chevron.right", label: L("后一篇"), key: .rightArrow, isPossible: pagesBack > 0)
        }
        .frame(maxWidth: .infinity)
        .padding(.bottom, 10)
    }

    private func turn(by step: Int, symbol: String, label: String, key: KeyEquivalent, isPossible: Bool) -> some View {
        IconButton(symbol: symbol, label: label) { withAnimation(.easeInOut(duration: 0.18)) { pagesBack += step } }
            .disabled(!isPossible)
            .keyboardShortcut(key, modifiers: [])
    }
}

/// 靠装订的那边是直角，翻开的那边是圆角
private struct PageShape: Shape {
    func path(in rect: CGRect) -> Path {
        UnevenRoundedRectangle(topLeadingRadius: 5, bottomLeadingRadius: 5, bottomTrailingRadius: 14, topTrailingRadius: 14, style: .continuous).path(in: rect)
    }
}

/// 点阵本子的一页：左边一道装订的凹痕和线孔。
private struct NotebookPage: View {
    static let spine: CGFloat = 20
    private static let step: CGFloat = 15

    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Theme.raised))
            for x in stride(from: Self.spine + Self.step, to: size.width - 6, by: Self.step) {
                for y in stride(from: Self.step, to: size.height - 4, by: Self.step) {
                    context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: 1.4, height: 1.4)), with: .color(Theme.ink.opacity(0.13)))
                }
            }
            let fold = CGRect(x: 0, y: 0, width: Self.spine, height: size.height)
            context.fill(Path(fold), with: .linearGradient(Gradient(colors: [Theme.ink.opacity(0.14), Theme.ink.opacity(0.03), Theme.ink.opacity(0)]), startPoint: .zero, endPoint: CGPoint(x: Self.spine, y: 0)))
            for y in stride(from: 26, to: size.height - 16, by: 26) {
                context.stroke(Path { $0.move(to: CGPoint(x: 8, y: y)); $0.addLine(to: CGPoint(x: 8, y: y + 12)) }, with: .color(Theme.accent.opacity(0.75)), style: StrokeStyle(lineWidth: 2, lineCap: .round))
            }
        }
        .accessibilityHidden(true)
    }
}

/// 下端剪了个缺口的书签带
private struct Bookmark: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY - rect.width * 0.5))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
            path.closeSubpath()
        }
    }
}
