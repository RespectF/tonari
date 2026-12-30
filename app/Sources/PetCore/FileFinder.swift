import Foundation

public struct FoundFile: Equatable, Sendable {
    public let path: String
    public let modified: String
}

public enum FileFinder {
    static let maxResults = 8
    /// 只有这些类型会直接打开；脚本、程序、安装包、可能带宏的旧版 Office 文档等只在访达里显示，由用户自己决定。
    static let openableTypes: Set<String> = [
        "pdf", "txt", "md", "csv", "rtf", "docx", "xlsx", "pptx", "pages", "numbers", "key",
        "png", "jpg", "jpeg", "heic", "gif", "webp", "mp4", "mov", "mp3", "m4a", "wav",
    ]

    public static func canOpen(_ path: String) -> Bool { openableTypes.contains((path as NSString).pathExtension.lowercased()) }

    public static func arguments(name: String, home: String) -> [String] {
        ["-onlyin", home, "-attr", "kMDItemFSContentChangeDate", "-name", name]
    }

    /// 解析 mdfind 的输出，去掉系统目录和依赖包，最近改过的排前面。
    public static func parse(_ output: String, home: String) -> [FoundFile] {
        Spotlight.rows(output, attribute: "kMDItemFSContentChangeDate").compactMap { path, date -> FoundFile? in
            let inside = path.hasPrefix(home) ? String(path.dropFirst(home.count)) : path
            guard !inside.hasPrefix("/Library/"), !inside.contains("/."), !inside.contains("/node_modules/") else { return nil }
            return FoundFile(path: path, modified: String(date.prefix(16)))
        }
        .sorted { $0.modified > $1.modified }
        .prefix(maxResults).map { $0 }
    }
}

/// `mdfind -attr` 的输出：每行是「路径   属性 = 值」。
enum Spotlight {
    static func rows(_ output: String, attribute: String) -> [(path: String, value: String)] {
        output.split(separator: "\n").compactMap { line in
            guard let range = line.range(of: "   \(attribute) = ", options: .backwards) else { return nil }
            return (String(line[..<range.lowerBound]), String(line[range.upperBound...]))
        }
    }
}

public enum AppMatcher {
    public static let searchArguments = ["-attr", "kMDItemDisplayName", "kMDItemContentType == 'com.apple.application-bundle'"]

    /// 只认正常安装位置的 App；每个同时登记系统语言的显示名和文件名，「备忘录」和 Notes 都能找到。
    public static func parse(_ output: String, home: String) -> [(name: String, path: String)] {
        let roots = ["/Applications/", "/System/Applications/", "\(home)/Applications/"]
        return Spotlight.rows(output, attribute: "kMDItemDisplayName")
            .filter { row in roots.contains(where: row.path.hasPrefix) || row.path == "/System/Library/CoreServices/Finder.app" }
            .filter { row in !row.path.dropLast(4).contains(".app/") }
            .flatMap { row in [(row.value, row.path), ((row.path as NSString).lastPathComponent, row.path)] }
    }

    /// 完全同名优先，其次唯一的部分匹配；有多个就让对方挑。
    public static func pick(_ wanted: String, from apps: [(name: String, path: String)]) throws -> String {
        let key = normalized(wanted)
        if let exact = apps.first(where: { normalized($0.name) == key }) { return exact.path }
        let partial = apps.filter { normalized($0.name).contains(key) }
        let paths = Set(partial.map(\.path))
        if paths.count == 1, let path = paths.first { return path }
        if paths.isEmpty { throw ToolError("没找到叫「\(wanted)」的 App") }
        throw ToolError("有好几个：\(partial.map(\.name).prefix(6).joined(separator: "、"))，要哪个？")
    }

    private static func normalized(_ name: String) -> String {
        let base = name.lowercased().replacingOccurrences(of: " ", with: "")
        return base.hasSuffix(".app") ? String(base.dropLast(4)) : base
    }
}
