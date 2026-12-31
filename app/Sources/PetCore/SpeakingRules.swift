import Foundation

/// 告诉模型用什么语言说话、写字，加在提示词最后。简体中文不用加。和 Windows 版的 `core/lang.js` 一字不差。
extension Language {
    /// 写给模型看的语言名
    private var described: String? {
        switch self {
        case .zhHans: nil
        case .zhHant: "繁体中文（台湾用语）"
        case .en: "英语"
        case .ja: "日语"
        }
    }

    private var manner: String {
        switch self {
        case .zhHans, .zhHant: ""
        case .en: "，像母语者平时发消息那样自然，通常一两句，不超过 40 个词"
        case .ja: "，像熟人之间发 LINE 那样自然，通常一两句，不超过 80 个字"
        }
    }

    private var noteStyle: String {
        switch self {
        case .zhHans: ""
        case .zhHant: "主语仍用“对方”，例如“對方不吃香菜”"
        case .en: "不写主语，例如 Doesn't eat cilantro"
        case .ja: "不写主语，例如 パクチーが苦手"
        }
    }

    /// 聊天
    public var speakRule: String? {
        described.map { "用\($0)说话\(manner)；对方换了语言就跟着换。用工具记事、定提醒、写笔记时，里面的话也用\($0)。" }
    }

    var diaryRule: String? { described.map { "日记用\($0)写\(self == .en ? "，80 到 160 个词" : "")。" } }
    var memoryRule: String? { described.map { "每条记忆用\($0)写，\(noteStyle)。" } }
    /// 惦记你、主动问的那一句
    var lineRule: String? { described.map { "这句话用\($0)写。" } }
}
