import AppKit
import PetCore
@preconcurrency import ScreenCaptureKit

/// 等你确认要不要发的截图或文件，只在内存里，发送或关闭聊天窗后就丢掉。
struct Peek: Sendable {
    let label: String
    /// 截图拍的是什么；你拖来的文件没有这一项
    let scope: PeekScope?
    let image: CGImage?
    let jpeg: Data?
    /// 文件里的文字
    let text: String?
    /// 发送前给你看的说明，例如只看了前几页
    let note: String?

    init(label: String, scope: PeekScope?, image: CGImage, note: String? = nil) throws {
        guard let data = NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.85])
        else { throw PeekError.failed(L("图片转换失败")) }
        (self.label, self.scope, self.image, jpeg, text, self.note) = (label, scope, image, data, nil, note)
    }

    init(label: String, text: String, note: String) {
        (self.label, scope, image, jpeg, self.text, self.note) = (label, nil, nil, nil, text, note)
    }

    /// 发送前的提醒：预览只看得到开头，后面藏着密钥时你不一定发现
    var warning: String? { text.map(SharedFile.mentionsSecret) == true ? L("里面好像有密码或密钥，发之前先看看") : nil }
}

enum PeekError: LocalizedError {
    case notAllowed, failed(String)

    var errorDescription: String? {
        switch self {
        case .notAllowed: L("要先允许我看屏幕：在「录屏与系统录音」里打开「邻桌」，再点一次「看一眼」。如果列表里已经开着，先用减号删掉它再重新添加。")
        case let .failed(reason): L("没看成：{reason}", ["reason": reason])
        }
    }
}

struct FrontApp: Equatable, Sendable {
    let pid: pid_t
    let name: String
}

@MainActor
protocol Peeking {
    func peek(_ scope: PeekScope, app: FrontApp?) async throws -> Peek
}

/// 只在你点「看一眼」时截一张，没有任何定时或自动截屏。
struct ScreenPeeker: Peeking {
    func peek(_ scope: PeekScope, app: FrontApp?) async throws -> Peek {
        guard CGPreflightScreenCaptureAccess() else {
            CGRequestScreenCaptureAccess()
            throw PeekError.notAllowed
        }
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            let front = app.flatMap { PeekTarget.frontWindow(of: $0.pid, in: Self.windowsFrontToBack()) }
            if scope == .window, let front, let app, let window = content.windows.first(where: { $0.windowID == front.id }) {
                return try await Peek(label: L("「{app}」窗口", ["app": app.name]), scope: .window, image: capture(SCContentFilter(desktopIndependentWindow: window)))
            }
            // 要整屏，或者当前 App 没有窗口：拍它所在的那块屏幕，去掉桌宠自己
            let center = front.map { CGPoint(x: $0.frame.midX, y: $0.frame.midY) }
            let display = content.displays.first { display in center.map(display.frame.contains) ?? false }
                ?? content.displays.first { $0.displayID == CGMainDisplayID() } ?? content.displays.first
            guard let display else { throw PeekError.failed(L("没找到屏幕")) }
            let me = content.applications.filter { $0.processID == ProcessInfo.processInfo.processIdentifier }
            return try await Peek(label: L("整个屏幕"), scope: .screen,
                                  image: capture(SCContentFilter(display: display, excludingApplications: me, exceptingWindows: [])))
        } catch let error as PeekError {
            throw error
        } catch {
            throw PeekError.failed(error.localizedDescription)
        }
    }

    private func capture(_ filter: SCContentFilter) async throws -> CGImage {
        let size = PeekTarget.pixelSize(points: filter.contentRect.size, scale: CGFloat(filter.pointPixelScale))
        let options = SCStreamConfiguration()
        options.width = Int(size.width)
        options.height = Int(size.height)
        options.showsCursor = false
        options.ignoreShadowsSingleWindow = true
        return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: options)
    }

    private static func windowsFrontToBack() -> [ScreenWindow] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[CFString: Any]] ?? []
        return list.compactMap { item in
            guard let id = item[kCGWindowNumber] as? UInt32, let pid = item[kCGWindowOwnerPID] as? Int32,
                  let layer = item[kCGWindowLayer] as? Int, let bounds = item[kCGWindowBounds] as? NSDictionary,
                  let frame = CGRect(dictionaryRepresentation: bounds) else { return nil }
            return ScreenWindow(id: id, ownerPID: pid, layer: layer, frame: frame)
        }
    }
}

/// 自检用：拿一张现成的图片冒充截图（环境变量 DESKPET_PEEK_IMAGE），不需要屏幕录制权限。
struct FilePeeker: Peeking {
    let file: URL

    static var fromEnvironment: FilePeeker? {
        ProcessInfo.processInfo.environment["DESKPET_PEEK_IMAGE"].map { FilePeeker(file: URL(fileURLWithPath: $0)) }
    }

    func peek(_ scope: PeekScope, app: FrontApp?) async throws -> Peek {
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw PeekError.failed("读不到测试图片") }
        return try Peek(label: scope == .window ? "「测试」窗口" : L("整个屏幕"), scope: scope, image: image)
    }
}
