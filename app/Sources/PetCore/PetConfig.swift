import Foundation

public struct PetConfig: Codable, Equatable, Sendable {
    /// 桌面上现在是谁，对应角色文件夹的名字
    public var character = CharacterStore.defaultID
    /// 用户对各个角色的改动，换来换去不会丢
    public var changes: [String: CharacterChanges] = [:]
    /// 界面和她说话用的语言：`auto` 跟随系统，或者某个编号
    public var language = Language.automatic
    /// 新人引导走完了没有。只有第一次安装的人会从没走完开始
    public var guided = true
    /// 你自己填的名字、年龄和描述
    public var me = UserProfile()
    /// 开启后不主动冒泡，只在你点它时说话。
    public var quiet = false
    /// 连续用电脑多少分钟提醒休息，0 为关闭。
    public var breakMinutes = 50
    /// 是否允许她动手（打开 App、找文件、提醒等）。
    public var tools = true
    /// 交代的事能不能在后台慢慢办，每天最多接几件
    public var tasks = true
    public var tasksPerDay = 10
    /// 是否知道你在用哪个 App（只看名字和时长）。
    public var appAwareness = true
    /// 是否把关于你的事记进长期记忆。
    public var memory = true
    /// 每晚写一篇日记，会用一次模型。
    public var diary = true
    /// 过节时送祝福、放特效。
    public var festivals = true
    /// 惦记你提过的事，事后主动问一句，每天最多用一次模型。
    public var care = true
    /// 穿什么：`auto` 跟着节日、早晚和季节换，`usual` 一直穿平时那身，或者某一套的名字。
    public var outfit = "auto"
    /// 没事时躲到屏幕右边缘，只探出脑袋。
    public var autoHide = true
    /// 有新版就下好，趁你不用电脑时换上
    public var autoUpdate = true
    /// 她在屏幕上有多高（点）
    public var height = 240

    public static var sizes: [(title: String, height: Int)] { [(L("小"), 180), (L("中"), 240), (L("大"), 320)] }
    /// 0.4 的形象头更大，同样一档现在要高一些才看得清脸
    private static let legacyHeights = [150: 180, 200: 240, 260: 320]

    static let heights = 100...400

    /// 0.4 及更早只有一个角色，名字、性格、模型直接写在最外层
    private enum LegacyKeys: String, CodingKey { case name, model, persona, claudePath }

    public init() {}

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        let base = PetConfig()
        let id = try box.decodeIfPresent(String.self, forKey: .character) ?? base.character
        character = CharacterStore.isValidID(id) ? id : base.character
        changes = try box.decodeIfPresent([String: CharacterChanges].self, forKey: .changes)
            ?? Self.legacyChanges(try decoder.container(keyedBy: LegacyKeys.self))
        language = Language.tidy(try box.decodeIfPresent(String.self, forKey: .language) ?? base.language)
        guided = try box.decodeIfPresent(Bool.self, forKey: .guided) ?? base.guided
        me = try box.decodeIfPresent(UserProfile.self, forKey: .me) ?? base.me
        quiet = try box.decodeIfPresent(Bool.self, forKey: .quiet) ?? base.quiet
        breakMinutes = max(0, try box.decodeIfPresent(Int.self, forKey: .breakMinutes) ?? base.breakMinutes)
        tools = try box.decodeIfPresent(Bool.self, forKey: .tools) ?? base.tools
        tasks = try box.decodeIfPresent(Bool.self, forKey: .tasks) ?? base.tasks
        tasksPerDay = min(max(1, try box.decodeIfPresent(Int.self, forKey: .tasksPerDay) ?? base.tasksPerDay), 100)
        appAwareness = try box.decodeIfPresent(Bool.self, forKey: .appAwareness) ?? base.appAwareness
        memory = try box.decodeIfPresent(Bool.self, forKey: .memory) ?? base.memory
        diary = try box.decodeIfPresent(Bool.self, forKey: .diary) ?? base.diary
        festivals = try box.decodeIfPresent(Bool.self, forKey: .festivals) ?? base.festivals
        care = try box.decodeIfPresent(Bool.self, forKey: .care) ?? base.care
        outfit = try box.decodeIfPresent(String.self, forKey: .outfit) ?? base.outfit
        autoHide = try box.decodeIfPresent(Bool.self, forKey: .autoHide) ?? base.autoHide
        autoUpdate = try box.decodeIfPresent(Bool.self, forKey: .autoUpdate) ?? base.autoUpdate
        let saved = try box.decodeIfPresent(Int.self, forKey: .height) ?? base.height
        let wanted = box.contains(.character) ? saved : Self.legacyHeights[saved] ?? saved
        height = min(max(wanted, Self.heights.lowerBound), Self.heights.upperBound)
    }

    private static func legacyChanges(_ box: KeyedDecodingContainer<LegacyKeys>) throws -> [String: CharacterChanges] {
        let model = try box.decodeIfPresent(String.self, forKey: .model)
        let path = try box.decodeIfPresent(String.self, forKey: .claudePath) ?? ""
        let old = CharacterChanges(name: try box.decodeIfPresent(String.self, forKey: .name),
                                   persona: try box.decodeIfPresent(String.self, forKey: .persona),
                                   brain: model.map { BrainConfig(kind: .claudeCode, model: $0, path: path) })
        return old.isEmpty ? [:] : [CharacterStore.defaultID: old]
    }

    /// 和预设一样的改动去掉，以后预设更新能跟上。
    public func tidied(for packs: [CharacterPack]) -> PetConfig {
        var next = self
        for pack in packs {
            guard let current = changes[pack.id] else { continue }
            let real = CharacterChanges(from: pack.sheet(with: current), comparedTo: pack.preset)
            next.changes[pack.id] = real.isEmpty ? nil : real
        }
        return next
    }

    public static func load(from file: URL) throws -> PetConfig? {
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        return try JSONDecoder().decode(PetConfig.self, from: Data(contentsOf: file))
    }

    public func save(to file: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try encoder.encode(self).write(to: file, options: .atomic)
    }
}
