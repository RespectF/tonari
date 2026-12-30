import Foundation

/// 你是谁：自己在设置里填的，几个角色共用。存在本机，聊天和写日记时会发给当前选的模型。
public struct UserProfile: Codable, Equatable, Sendable {
    public static let maxName = 20
    public static let maxAbout = 300
    static let ages = 1...120
    private static let adultAge = 18

    public var name: String
    public var age: Int?
    /// 做什么的、喜欢什么、希望她怎么跟你相处
    public var about: String

    public init(name: String = "", age: Int? = nil, about: String = "") { (self.name, self.age, self.about) = (name, age, about) }

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        self = UserProfile(name: try box.decodeIfPresent(String.self, forKey: .name) ?? "", age: try box.decodeIfPresent(Int.self, forKey: .age),
                           about: try box.decodeIfPresent(String.self, forKey: .about) ?? "").cleaned
    }

    public var isEmpty: Bool { name.isEmpty && age == nil && about.isEmpty }

    /// 去掉多余的空白和看不见的字，太长就截断，年龄离谱就当没填。
    public var cleaned: UserProfile {
        let flat = ToolCall.visible(name).components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
        return UserProfile(name: String(flat.prefix(Self.maxName)), age: age.flatMap { Self.ages.contains($0) ? $0 : nil },
                           about: String(ToolCall.visible(about).trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxAbout)))
    }

    /// 输入框里的年龄；空着就是不说。`30 岁`、全角数字也认。
    public static func age(from text: String) throws -> Int? {
        let plain = (text.applyingTransform(.fullwidthToHalfwidth, reverse: false) ?? text).replacingOccurrences(of: "岁", with: "").trimmingCharacters(in: .whitespaces)
        guard !plain.isEmpty else { return nil }
        guard let age = Int(plain), ages.contains(age) else { throw ToolError("年龄填 \(ages.lowerBound) 到 \(ages.upperBound) 的整数，不想说就空着") }
        return age
    }

    /// 放进提示词的介绍；什么都没填就是 nil
    var card: String? {
        guard !isEmpty else { return nil }
        let lines = [
            name.isEmpty ? nil : "名字：\(name)",
            age.map { "年龄：\($0) 岁" + ($0 < Self.adultAge ? "（未成年：不聊恋爱暧昧、烟酒赌博，像靠谱的大朋友那样相处）" : "") },
            about.isEmpty ? nil : "描述：\(about)",
        ]
        return "对方是谁（对方在设置里自己填的）：\n" + lines.compactMap { $0 }.joined(separator: "\n")
    }
}
