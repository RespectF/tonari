import Foundation
import PetCore

/// 用量账本。聊天、写日记、整理记忆、后台办事都往这一份里记；每次现读现写，不用到处传
@MainActor
enum UsageKeeper {
    static let changed = Notification.Name("LinzhuoUsageChanged")

    /// 存不上也照常聊天，只是少记一笔
    static func add(_ record: UsageBook.Record, to paths: PetPaths) {
        do { try UsageBook.open(paths.usage).adding(record, at: Date()).save(to: paths.usage) } catch { Log.note("用量没存上：\(error)") }
        NotificationCenter.default.post(name: changed, object: nil)
    }

    static func summary(_ paths: PetPaths) -> UsageBook.Summary {
        do { return try UsageBook.load(from: paths.usage).summary(at: Date()) } catch {
            Log.note("用量读不出来：\(error)")
            return UsageBook.Summary()
        }
    }
}
