import PetCore

/// 翻译表在程序包的 `Languages` 里，一种语言一个文件。
@MainActor
enum LanguageTables {
    /// `choice` 是 `auto` 或某个编号；返回实际用上的语言。表读坏了就先用原文，不耽误别的。
    @discardableResult
    static func use(_ choice: String) -> Language {
        let next = Language.resolve(choice)
        do { try Language.use(next, tables: PetArt.assetsFolder.appending(path: "Languages")) } catch { Log.note("翻译表读取失败：\(error)") }
        return next
    }
}
