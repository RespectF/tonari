import CryptoKit
import Foundation

/// 下好的安装包放在哪，和「哪一版已经自动换过」的记录
public struct UpdateShelf: Sendable {
    public struct WrongFile: Error {}

    public let folder: URL

    public init(folder: URL) { self.folder = folder }

    private var note: URL { folder.appending(path: "state.json") }
    /// 换上之后，新版开起来就把它拿掉；一直在，说明新版没开起来，要换回旧的
    public var pending: URL { folder.appending(path: "pending") }

    public func file(for release: AppRelease) -> URL { folder.appending(path: "Linzhuo-\(release.version)-mac.zip") }

    public var tried: String? { (try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: note)))?["tried"] }

    public func remember(tried version: String?) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try JSONEncoder().encode(version.map { ["tried": $0] } ?? [:]).write(to: note, options: .atomic)
    }

    func has(_ release: AppRelease) -> Bool { FileManager.default.fileExists(atPath: file(for: release).path) }
    public func holds(_ release: AppRelease) -> Bool { Self.hash(of: file(for: release)) == release.hash }

    /// 大小和校验码都对才收下
    public func take(_ download: URL, for release: AppRelease) throws {
        guard Self.hash(of: download) == release.hash else {
            try? FileManager.default.removeItem(at: download)
            throw WrongFile()
        }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        sweep()
        try FileManager.default.moveItem(at: download, to: file(for: release))
    }

    /// 旧安装包不留着占地方
    public func sweep() {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        for file in files where file.lastPathComponent.hasPrefix("Linzhuo-") && file.pathExtension == "zip" { try? FileManager.default.removeItem(at: file) }
    }

    /// 没有这个文件返回 nil
    static func hash(of file: URL) -> String? {
        guard let handle = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? handle.close() }
        var hasher = SHA256()
        while let piece = try? autoreleasepool(invoking: { try handle.read(upToCount: 1 << 20) }), !piece.isEmpty { hasher.update(data: piece) }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }
}
