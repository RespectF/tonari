import Foundation

public struct ChatMessage: Codable, Equatable, Identifiable, Sendable {
    public enum Role: String, Codable, Sendable { case user, pet }

    /// 用外接工具、翻做法的记录：发了什么、收到什么，点开才看得到
    public struct Trace: Codable, Equatable, Sendable {
        public let sent: String
        public let got: String

        public init(sent: String, got: String) { (self.sent, self.got) = (sent, got) }
    }

    public let id: UUID
    public let role: Role
    public let text: String
    public let date: Date
    /// 程序留的一条记录（记住了什么、取消了什么），不是她说的话
    public let isNote: Bool
    public let trace: Trace?
    /// 说这句时，对话里已经有外来的内容，她可能复述过
    public let isFromOutside: Bool

    public init(role: Role, text: String, date: Date = Date(), id: UUID = UUID(), isNote: Bool = false, trace: Trace? = nil, isFromOutside: Bool = false) {
        (self.id, self.role, self.text, self.date, self.isNote, self.trace, self.isFromOutside) = (id, role, text, date, isNote, trace, isFromOutside)
    }

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        self.init(role: try box.decode(Role.self, forKey: .role), text: try box.decode(String.self, forKey: .text), date: try box.decode(Date.self, forKey: .date), id: try box.decode(UUID.self, forKey: .id),
                  isNote: try box.decodeIfPresent(Bool.self, forKey: .isNote) ?? false, trace: try box.decodeIfPresent(Trace.self, forKey: .trace), isFromOutside: try box.decodeIfPresent(Bool.self, forKey: .isFromOutside) ?? false)
    }

    /// 标上“说这句时有外来内容”
    public var markedOutside: ChatMessage { ChatMessage(role: role, text: text, date: date, id: id, isNote: isNote, trace: trace, isFromOutside: true) }
}

/// 聊天记录只存在本机，最多留 `maxStored` 条。
public struct ChatHistory: Codable, Equatable, Sendable {
    static let maxStored = 200

    public let messages: [ChatMessage]

    public init(messages: [ChatMessage] = []) { self.messages = Array(messages.suffix(Self.maxStored)) }

    public func appending(_ message: ChatMessage) -> ChatHistory { ChatHistory(messages: messages + [message]) }

    public func removing(_ id: UUID) -> ChatHistory { ChatHistory(messages: messages.filter { $0.id != id }) }

    public static func load(from file: URL) throws -> ChatHistory {
        guard FileManager.default.fileExists(atPath: file.path) else { return ChatHistory() }
        return try JSONDecoder().decode(ChatHistory.self, from: Data(contentsOf: file))
    }

    public func save(to file: URL) throws {
        try JSONEncoder().encode(self).write(to: file, options: .atomic)
    }
}
