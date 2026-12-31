import Foundation

/// 形状不固定的 JSON：外接工具的参数格式、要发的内容、收到的结果。
public enum JSONValue: Equatable, Sendable {
    case null
    case bool(Bool)
    case integer(Int)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public subscript(key: String) -> JSONValue? {
        if case let .object(fields) = self { fields[key] } else { nil }
    }

    public var text: String? { if case let .string(text) = self { text } else { nil } }
    public var flag: Bool? { if case let .bool(flag) = self { flag } else { nil } }
    public var whole: Int? { if case let .integer(number) = self { number } else { nil } }
    public var list: [JSONValue]? { if case let .array(list) = self { list } else { nil } }
    public var fields: [String: JSONValue]? { if case let .object(fields) = self { fields } else { nil } }
}

extension JSONValue: Codable {
    public init(from decoder: Decoder) throws {
        let box = try decoder.singleValueContainer()
        if box.decodeNil() { self = .null }
        else if let flag = try? box.decode(Bool.self) { self = .bool(flag) }
        else if let whole = try? box.decode(Int.self) { self = .integer(whole) }
        else if let number = try? box.decode(Double.self) { self = .number(number) }
        else if let text = try? box.decode(String.self) { self = .string(text) }
        else if let list = try? box.decode([JSONValue].self) { self = .array(list) }
        else { self = .object(try box.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var box = encoder.singleValueContainer()
        switch self {
        case .null: try box.encodeNil()
        case let .bool(flag): try box.encode(flag)
        case let .integer(whole): try box.encode(whole)
        case let .number(number): try box.encode(number)
        case let .string(text): try box.encode(text)
        case let .array(list): try box.encode(list)
        case let .object(fields): try box.encode(fields)
        }
    }
}

extension JSONValue {
    private static let maxDepth = 64

    public init(parsing data: Data) throws {
        guard !Self.isTooDeep(data) else { throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "套得太深，或不是 UTF-8")) }
        self = try JSONDecoder().decode(JSONValue.self, from: data)
    }

    /// 一层套一层地解析，套得太深会把线程撑爆、整个 App 闪退，先数一遍。出现 0 说明是别的编码，数不准，也不收
    private static func isTooDeep(_ data: Data) -> Bool {
        data.withUnsafeBytes { bytes in
            var (depth, isInText, isEscaped) = (0, false, false)
            for byte in bytes {
                if isEscaped { isEscaped = false; continue }
                switch byte {
                case 0: return true
                case UInt8(ascii: "\\") where isInText: isEscaped = true
                case UInt8(ascii: "\""): isInText.toggle()
                case UInt8(ascii: "["), UInt8(ascii: "{"): if !isInText { depth += 1 }
                case UInt8(ascii: "]"), UInt8(ascii: "}"): if !isInText { depth -= 1 }
                default: break
                }
                if depth > maxDepth { return true }
            }
            return false
        }
    }

    var isShallow: Bool { fits(Self.maxDepth) }

    private func fits(_ room: Int) -> Bool {
        guard let inner = list ?? fields.map({ Array($0.values) }) else { return true }
        return room > 0 && inner.allSatisfy { $0.fits(room - 1) }
    }

    /// 键按字母排好，同样的内容每次写出来都一样。
    public func encoded(isPretty: Bool = false) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = isPretty ? [.sortedKeys, .withoutEscapingSlashes, .prettyPrinted] : [.sortedKeys, .withoutEscapingSlashes]
        encoder.nonConformingFloatEncodingStrategy = .convertToString(positiveInfinity: "Infinity", negativeInfinity: "-Infinity", nan: "NaN")
        return (try? encoder.encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? "null"
    }

    /// 从 `JSONSerialization` 读出来的内容转过来；不认识的当成 null。
    public init(any value: Any) {
        switch value {
        case let number as NSNumber where CFGetTypeID(number) == CFBooleanGetTypeID(): self = .bool(number.boolValue)
        case let number as NSNumber: self = CFNumberIsFloatType(number) ? .number(number.doubleValue) : .integer(number.intValue)
        case let text as String: self = .string(text)
        case let list as [Any]: self = .array(list.map(JSONValue.init(any:)))
        case let fields as [String: Any]: self = .object(fields.mapValues(JSONValue.init(any:)))
        default: self = .null
        }
    }

    /// 交给 `JSONSerialization` 的写法。
    public var any: Any {
        switch self {
        case .null: NSNull()
        case let .bool(flag): flag
        case let .integer(whole): whole
        case let .number(number): number
        case let .string(text): text
        case let .array(list): list.map(\.any)
        case let .object(fields): fields.mapValues(\.any)
        }
    }

    /// 每段文字都过一遍，键也算。
    func mapText(_ change: (String) -> String) -> JSONValue {
        switch self {
        case let .string(text): .string(change(text))
        case let .array(list): .array(list.map { $0.mapText(change) })
        case let .object(fields): .object(Dictionary(fields.map { (change($0.key), $0.value.mapText(change)) }) { _, last in last })
        default: self
        }
    }
}
