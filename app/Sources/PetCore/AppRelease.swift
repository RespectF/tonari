import Foundation

/// 仓库里发布的一个正式版本，和它给这台 Mac 用的安装包。和 `windows/src/core/release.js` 同一套规矩
public struct AppRelease: Equatable, Sendable {
    /// 安装包按芯片分两个，名字里写着
    public enum Chip: String, Sendable {
        case apple = "mac-apple", intel = "mac-intel"

        public static var current: Chip {
            #if arch(arm64)
            .apple
            #else
            .intel
            #endif
        }
    }

    public static let latest = URL(string: "https://api.github.com/repos/RespectF/tonari/releases/latest")!
    public static let page = URL(string: "https://github.com/RespectF/tonari/releases/latest")!
    public static let downloads = "https://github.com/RespectF/tonari/releases/download/"
    private static let mostBytes = 500_000_000

    public let version: String
    public let url: URL
    public let size: Int
    public let hash: String

    public init(version: String, url: URL, size: Int, hash: String) { (self.version, self.url, self.size, self.hash) = (version, url, size, hash) }

    /// 缺了校验码、地址不对、大小离谱，都当没有
    public init?(_ json: JSONValue, chip: Chip = .current, downloads: String = downloads) {
        guard let tag = json["tag_name"]?.text, json["draft"]?.flag != true, json["prerelease"]?.flag != true else { return nil }
        let version = tag.hasPrefix("v") ? String(tag.dropFirst()) : tag
        guard Self.parts(version) != nil,
              let file = json["assets"]?.list?.first(where: { $0["name"]?.text == "Linzhuo-\(version)-\(chip.rawValue).zip" }),
              let hash = file["digest"]?.text?.wholeMatch(of: #/sha256:([0-9a-f]{64})/#)?.1,
              let size = file["size"]?.whole, (1...Self.mostBytes).contains(size),
              let address = file["browser_download_url"]?.text, address.hasPrefix(downloads), let url = URL(string: address) else { return nil }
        self.init(version: version, url: url, size: size, hash: String(hash))
    }

    /// 看不懂的都不算新
    public static func isNewer(_ next: String, than now: String) -> Bool {
        guard let (next, now) = parts(next).flatMap({ next in parts(now).map { (next, $0) } }) else { return false }
        return now.lexicographicallyPrecedes(next)
    }

    private static func parts(_ version: String) -> [Int]? {
        version.wholeMatch(of: #/(\d{1,4})\.(\d{1,4})\.(\d{1,4})/#).map { [Int($0.1)!, Int($0.2)!, Int($0.3)!] }
    }
}
