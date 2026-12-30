import Foundation

/// 她靠什么说话。
public enum BrainKind: String, Codable, CaseIterable, Sendable {
    case claudeCode = "claude-code", codex, api

    public var title: String {
        switch self {
        case .claudeCode: "Claude Code"
        case .codex: "Codex"
        case .api: "自己的模型 API"
        }
    }

    public var command: String { self == .codex ? "codex" : "claude" }
}

public struct BrainConfig: Codable, Equatable, Sendable {
    public var kind: BrainKind
    /// 留空用对方的默认模型
    public var model: String
    /// 命令行工具的绝对路径，留空自动找
    public var path: String
    /// 只有 `api` 用到，例如 `https://api.deepseek.com/v1`；密钥不写在这里，存在系统钥匙串
    public var baseURL: String

    public init(kind: BrainKind = .claudeCode, model: String = "", path: String = "", baseURL: String = "") {
        (self.kind, self.model, self.path, self.baseURL) = (kind, model, path, baseURL)
    }

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        self.init(kind: try box.decodeIfPresent(BrainKind.self, forKey: .kind) ?? .claudeCode,
                  model: try box.decodeIfPresent(String.self, forKey: .model) ?? "",
                  path: try box.decodeIfPresent(String.self, forKey: .path) ?? "",
                  baseURL: try box.decodeIfPresent(String.self, forKey: .baseURL) ?? "")
    }
}

extension BrainConfig {
    /// 本机命令行工具的位置；没装返回 nil
    public var executable: String? {
        // ChatGPT 桌面版自带一份 codex
        ToolLocator.find(kind.command, configured: path, extra: kind == .codex ? ["/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex"] : [])
    }
}

/// 一套角色：立绘之外的全部设定，对应角色文件夹里的 `character.json`。
public struct CharacterSheet: Codable, Equatable, Sendable {
    public var name: String
    public var tagline: String
    public var look: String
    public var persona: String
    /// 界面主色，形如 `#D97757`
    public var accent: String
    public var brain: BrainConfig
    /// 她平时提到的编程助手
    public var coder: String
    /// 写死在本地的台词，缺的用通用台词
    public var lines: [String: [String]]
    /// 每套衣服长什么样，键是 `Outfit` 的名字；她换上后会知道自己穿着什么
    public var outfits: [String: String]

    public init(name: String, tagline: String = "", look: String = "", persona: String = "", accent: String = CharacterSheet.defaultAccent,
                brain: BrainConfig = BrainConfig(), coder: String = "Claude Code", lines: [String: [String]] = [:], outfits: [String: String] = [:]) {
        self.name = name
        self.tagline = tagline
        self.look = look
        self.persona = persona
        self.accent = accent
        self.brain = brain
        self.coder = coder
        self.lines = lines
        self.outfits = outfits
    }

    public static let defaultAccent = "#D97757"

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        self.init(name: try box.decode(String.self, forKey: .name),
                  tagline: try box.decodeIfPresent(String.self, forKey: .tagline) ?? "",
                  look: try box.decodeIfPresent(String.self, forKey: .look) ?? "",
                  persona: try box.decodeIfPresent(String.self, forKey: .persona) ?? "",
                  accent: try box.decodeIfPresent(String.self, forKey: .accent) ?? Self.defaultAccent,
                  brain: try box.decodeIfPresent(BrainConfig.self, forKey: .brain) ?? BrainConfig(),
                  coder: try box.decodeIfPresent(String.self, forKey: .coder) ?? "Claude Code",
                  lines: try box.decodeIfPresent([String: [String]].self, forKey: .lines) ?? [:],
                  outfits: try box.decodeIfPresent([String: String].self, forKey: .outfits) ?? [:])
    }
}

/// 用户在预设之上改过的部分；没改的留空，跟着预设走。
public struct CharacterChanges: Codable, Equatable, Sendable {
    public var name: String?
    public var look: String?
    public var persona: String?
    public var brain: BrainConfig?

    public init(name: String? = nil, look: String? = nil, persona: String? = nil, brain: BrainConfig? = nil) {
        (self.name, self.look, self.persona, self.brain) = (name, look, persona, brain)
    }

    public var isEmpty: Bool { self == CharacterChanges() }

    /// 只留下和预设不同的。
    public init(from sheet: CharacterSheet, comparedTo preset: CharacterSheet) {
        self.init(name: sheet.name == preset.name ? nil : sheet.name, look: sheet.look == preset.look ? nil : sheet.look,
                  persona: sheet.persona == preset.persona ? nil : sheet.persona, brain: sheet.brain == preset.brain ? nil : sheet.brain)
    }
}

public struct CharacterPack: Equatable, Identifiable, Sendable {
    public let id: String
    public let preset: CharacterSheet
    public let folder: URL
    public let isBuiltIn: Bool

    public func sheet(with changes: CharacterChanges?) -> CharacterSheet {
        var sheet = preset
        if let name = changes?.name, !name.isEmpty { sheet.name = name }
        if let look = changes?.look { sheet.look = look }
        if let persona = changes?.persona { sheet.persona = persona }
        if let brain = changes?.brain { sheet.brain = brain }
        return sheet
    }
}

/// 自带的角色在程序包里，用户自己加的在数据目录的 `characters` 里。
public enum CharacterStore {
    public static let sheetName = "character.json"
    public static let defaultID = "claude"
    static let builtInOrder = [defaultID, "chatgpt", "deepseek"]

    /// 编号会拼进路径，只认这些字符。
    public static func isValidID(_ id: String) -> Bool { id.wholeMatch(of: /[a-z0-9][a-z0-9-]{0,39}/) != nil }

    /// 读不懂的文件夹跳过；和自带角色重名的不算数。
    public static func load(builtIn: URL, custom: URL) -> [CharacterPack] {
        let own = builtInOrder.compactMap { pack($0, in: builtIn, isBuiltIn: true) }
        let folders = (try? FileManager.default.contentsOfDirectory(at: custom, includingPropertiesForKeys: nil)) ?? []
        let added = folders.map(\.lastPathComponent).sorted()
            .filter { isValidID($0) && !builtInOrder.contains($0) }
            .compactMap { pack($0, in: custom, isBuiltIn: false) }
        return own + added
    }

    private static func pack(_ id: String, in root: URL, isBuiltIn: Bool) -> CharacterPack? {
        let folder = root.appending(path: id)
        guard let data = try? Data(contentsOf: folder.appending(path: sheetName)),
              var sheet = try? JSONDecoder().decode(CharacterSheet.self, from: data) else { return nil }
        // 角色文件夹可能是别人给的，不能由它指定运行哪个程序；要改位置只能在设置里填
        sheet.brain.path = ""
        return CharacterPack(id: id, preset: sheet, folder: folder, isBuiltIn: isBuiltIn)
    }

    public static func save(_ sheet: CharacterSheet, in folder: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try encoder.encode(sheet).write(to: folder.appending(path: sheetName), options: .atomic)
    }
}
