import Foundation

/// 编程助手的插件放在哪：自己编译的用源码目录，下载版自带一份在 App 里。
public enum PluginSource: Equatable, Sendable {
    case found(String)
    /// 刚下载、还没拖进「应用程序」：系统把它放在临时位置运行，这时给出的路径下次就失效了
    case notInstalled
    case missing

    static let connector = "scripts/connect.sh"

    /// `stamped` 是编译时写进 App 的源码目录，`resources` 是 App 的资源目录。
    public static func locate(stamped: String?, resources: URL?, exists: (String) -> Bool = FileManager.default.fileExists(atPath:)) -> PluginSource {
        if let stamped, exists("\(stamped)/\(connector)") { return .found(stamped) }
        guard let bundled = resources?.appending(path: "Plugin").path, exists("\(bundled)/\(connector)") else { return .missing }
        return bundled.contains("/AppTranslocation/") ? .notInstalled : .found(bundled)
    }

    /// 现在这份插件所在的文件夹
    public var folder: String? { if case let .found(folder) = self { folder } else { nil } }
    public var script: String? { folder.map { "\($0)/\(Self.connector)" } }

    /// 粘到终端里就能运行的安装命令
    public func command(for coder: String) -> String? { script.map { "'" + $0.replacingOccurrences(of: "'", with: "'\\''") + "' \(coder)" } }
}
