import Foundation

/// 写系统日志。内容可能来自外部，只能当参数，不能当格式串。
enum Log {
    static func note(_ text: String) { NSLog("%@", "DeskPet \(text)") }
}
