import AppKit
import PetCore

struct SpeechNote: Equatable {
    let text: String
    /// 点气泡时要切回的 App；没有就打开聊天。
    var hostApp: String?
    var opensDiary = false
    /// 点一下就算答应的那件事
    var nod: Nod?
    /// 点一下会怎样；空着就是打开聊天，不用特地说
    var hint: String?

    struct Nod: Equatable {
        let task: String
        let ask: String
    }

    /// 超过这么多字，气泡里显示不全；英文字母窄，放得下一倍
    private static var longSpeech: Int { Language.current == .en ? 220 : 110 }

    /// 按内容配上那行小字
    static func hinted(_ text: String, hostApp: String?, opensDiary: Bool, nod: Nod? = nil) -> SpeechNote {
        let hint = nod != nil ? L("点一下就去办") : opensDiary ? L("翻开日记") : hostApp.map { appName($0).map { L("切到 {app}", ["app": $0]) } ?? L("切过去") } ?? (text.count > longSpeech ? L("看全部") : nil)
        return SpeechNote(text: text, hostApp: hostApp, opensDiary: opensDiary, nod: nod, hint: hint)
    }

    private static func appName(_ id: String) -> String? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: id).map { FileManager.default.displayName(atPath: $0.path).replacingOccurrences(of: ".app", with: "") }
    }
}

enum BubbleMode: Equatable {
    case hidden
    case speech(SpeechNote)
    case chat
    case diary

    /// 开着大窗口时不用小气泡打断
    var isWindow: Bool { self == .chat || self == .diary }
}

/// 刚发出去、还没回完的那一句
struct Attempt {
    /// 这句留在聊天里的：你问的，和她说到一半的
    var messages: [UUID]
    let typed: String
    let shot: Peek?
    /// 这一轮她已经动过手
    var hasActed = false
}
