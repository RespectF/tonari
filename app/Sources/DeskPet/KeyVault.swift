import Foundation
import PetCore
import Security

/// 接口密钥只存在系统钥匙串里，不进设置文件。
enum KeyVault {
    private static let service = "local.desk-pet.api-key"

    struct Failure: LocalizedError {
        let status: OSStatus
        var errorDescription: String? { L("钥匙串没有打开：{reason}", ["reason": SecCopyErrorMessageString(status, nil) as String? ?? L("错误 {code}", ["code": "\(status)"])]) }
    }

    static func read(_ origin: String) throws -> String? {
        var item: CFTypeRef?
        let query = base(origin).merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw Failure(status: status) }
        return String(data: data, encoding: .utf8)
    }

    /// 只看有没有，不读内容，所以不会弹授权框。
    static func has(_ origin: String) -> Bool {
        SecItemCopyMatching(base(origin).merging([kSecReturnAttributes: true]) { $1 } as CFDictionary, nil) == errSecSuccess
    }

    static func save(_ key: String, for origin: String) throws {
        try delete(origin)
        let status = SecItemAdd(base(origin).merging([
            kSecValueData: Data(key.utf8), kSecAttrLabel: "\(L("邻桌"))：\(origin)", kSecAttrAccessible: kSecAttrAccessibleWhenUnlocked,
        ]) { $1 } as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    static func delete(_ origin: String) throws {
        let status = SecItemDelete(base(origin) as CFDictionary)
        guard [errSecSuccess, errSecItemNotFound].contains(status) else { throw Failure(status: status) }
    }

    private static func base(_ origin: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: origin]
    }
}
