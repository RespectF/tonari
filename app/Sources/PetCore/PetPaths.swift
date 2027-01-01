import Foundation

/// 桌宠在本机的全部文件都在这一个目录里，脚本 `scripts/common.sh` 用的是同一个位置。
public struct PetPaths: Sendable {
    public let root: URL

    public init(root: URL) { self.root = root }

    public static var standard: PetPaths {
        let custom = ProcessInfo.processInfo.environment["DESKPET_HOME"].map { URL(fileURLWithPath: $0) }
        return PetPaths(root: custom ?? URL.applicationSupportDirectory.appending(path: "DeskPet"))
    }

    public var config: URL { root.appending(path: "config.json") }
    /// 每个角色各有一份聊天记录和日记
    public func history(of character: String) -> URL { person(character).appending(path: "chat-history.json") }
    public func diary(of character: String) -> URL { person(character).appending(path: "diary") }
    private func person(_ id: String) -> URL { root.appending(path: "people").appending(path: id) }
    /// 用户自己加的形象
    public var characters: URL { root.appending(path: "characters") }
    public var sessions: URL { root.appending(path: "sessions") }
    public var timers: URL { root.appending(path: "timers.json") }
    /// 写日记用的当天记录，写完就删
    public var dayBook: URL { root.appending(path: "day-log.json") }
    /// 用自己的模型 API 花了多少 token
    public var usage: URL { root.appending(path: "usage.json") }
    public var memory: URL { root.appending(path: "memory.json") }
    /// 她惦记着、到时候要问的事
    public var followUps: URL { root.appending(path: "follow-ups.json") }
    /// 你接的外面的工具；密钥不在里面
    public var servers: URL { root.appending(path: "servers.json") }
    /// 本机运行的外接工具从这个空文件夹启动
    public var serverHome: URL { root.appending(path: "server-home") }
    /// 你教她的做法：清单，和说明文字的副本
    public var skillList: URL { root.appending(path: "skills.json") }
    public var skills: URL { root.appending(path: "skills") }
    /// 桌宠和聊天进程之间传工具请求的通道
    public var toolSocket: URL { root.appending(path: "tools.sock") }
    /// 闲聊进程的工作目录，空目录，不碰你的项目。
    public var chatHome: URL { root.appending(path: "chat-home") }
    /// 闲聊进程自己的插件目录，一直是空的；用户装的插件它用不上，也不该去读。
    public var chatPlugins: URL { root.appending(path: "chat-plugins") }
    /// 交代给她的事，一件一个文件，由共用核心来写
    public var tasks: URL { root.appending(path: "tasks") }
    /// 下好的新版，和更新的记录
    public var updates: URL { root.appending(path: "updates") }
    /// 共用核心从这个空文件夹启动
    public var coreHome: URL { root.appending(path: "core-home") }
    /// 用户主动退出的标记：有它在，新会话不会把桌宠自动拉起来。
    public var quitFlag: URL { root.appending(path: "quit-by-user") }

    public func prepare() throws {
        for directory in [root, sessions, chatHome, chatPlugins, characters, serverHome, skills, coreHome, person(CharacterStore.defaultID)] {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                    attributes: [.posixPermissions: 0o700])
        }
        try adoptLegacyFiles()
        // 目录可能已由脚本建好，聊天记录在里面，统一收紧为仅本人可读
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: root.path)
    }
}

extension PetPaths {
    /// 0.4 及更早只有一个角色，聊天记录直接放在最外层，搬到她名下。
    private func adoptLegacyFiles() throws {
        let old = root.appending(path: "chat-history.json"), new = history(of: CharacterStore.defaultID)
        guard FileManager.default.fileExists(atPath: old.path), !FileManager.default.fileExists(atPath: new.path) else { return }
        try FileManager.default.moveItem(at: old, to: new)
    }
}

/// 找命令行工具；从访达启动的 App 拿不到终端里的 PATH，只能挨个看常见位置。
public enum ToolLocator {
    public static func candidates(_ command: String, configured: String, home: String) -> [String] {
        let known = ["\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "\(home)/.\(command)/local", "\(home)/.npm-global/bin", "\(home)/.bun/bin", "\(home)/.volta/bin"]
        return configured.isEmpty ? known.map { "\($0)/\(command)" } : [configured]
    }

    /// `extra` 是最后才看的位置，例如别的 App 里自带的一份
    public static func find(_ command: String, configured: String = "", home: String = NSHomeDirectory(), extra: [String] = []) -> String? {
        (candidates(command, configured: configured, home: home) + (configured.isEmpty ? extra : [])).first(where: FileManager.default.isExecutableFile)
    }
}
