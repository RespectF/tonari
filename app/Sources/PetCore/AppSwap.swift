import Foundation
import Security

/// 用新的 App 换掉正在跑的这一个。只认同一张证书签的：校验码和安装包来自同一个地方，签名才证明真是我们发的
public struct AppSwap: Sendable {
    /// 为什么不能自动换
    public enum Obstacle: Equatable, Sendable {
        /// 自己编译的，签名不是发布用的那张
        case ownBuild
        /// 还在「下载」里，系统把它放到临时位置运行
        case translocated
        case noAccess
    }

    public struct Broken: Error, CustomStringConvertible {
        public let description: String
        init(_ description: String) { self.description = description }
    }

    /// 换上去的那一份，和放它的临时文件夹
    public struct Unpacked: Equatable, Sendable {
        public let app: URL
        let stage: URL
        public func discard() { try? FileManager.default.removeItem(at: stage) }
    }

    /// 发布用的证书（`sign-setup.sh` 建的 Linzhuo Local Signing）。换了证书，旧版就认不出新版，用户要手动装一次
    private static let certificate = "c3bb39a32d8cb8216a3a2e3e600819865cc198a6"

    let app: URL
    let identifier: String

    public init(app: URL, identifier: String) { (self.app, self.identifier) = (app, identifier) }

    /// 正在跑的这个能不能换。只查自己的身份，不把整个 App 算一遍，不耽误打开
    public var obstacle: Obstacle? {
        if app.path.contains("/AppTranslocation/") { return .translocated }
        guard isRunningOurs else { return .ownBuild }
        let files = FileManager.default
        return files.isWritableFile(atPath: app.path) && files.isWritableFile(atPath: app.deletingLastPathComponent().path) ? nil : .noAccess
    }

    private var rule: SecRequirement? {
        var rule: SecRequirement?
        let text = "identifier \"\(identifier)\" and certificate leaf = H\"\(Self.certificate)\""
        return SecRequirementCreateWithString(text as CFString, [], &rule) == errSecSuccess ? rule : nil
    }

    private var isRunningOurs: Bool {
        var code: SecCode?
        guard let rule, SecCodeCopySelf([], &code) == errSecSuccess, let code else { return false }
        return SecCodeCheckValidity(code, [], rule) == errSecSuccess
    }

    /// 里里外外的签名都完整，而且是我们签的
    func isOurs(_ app: URL) -> Bool {
        var code: SecStaticCode?
        guard let rule, SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code else { return false }
        let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSCheckNestedCode | kSecCSStrictValidate)
        return SecStaticCodeCheckValidity(code, flags, rule) == errSecSuccess
    }

    /// 解压到和 App 同一块盘上，认过签名和版本才算数
    public func unpack(_ package: URL, version: String) async throws -> Unpacked {
        let stage = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: app, create: true)
        do {
            let result = try await Command.run("/usr/bin/ditto", ["-x", "-k", package.path, stage.path], timeout: 120)
            guard result.status == 0 else { throw Broken("解压失败：\(result.errors)") }
            let apps = try FileManager.default.contentsOfDirectory(at: stage, includingPropertiesForKeys: nil).filter { $0.pathExtension == "app" }
            guard let next = apps.first, apps.count == 1 else { throw Broken("安装包里应该正好有一个 App") }
            guard isOurs(next) else { throw Broken("签名不对") }
            let info = NSDictionary(contentsOf: next.appending(path: "Contents/Info.plist"))
            guard info?["CFBundleShortVersionString"] as? String == version else { throw Broken("版本和发布的对不上") }
            return Unpacked(app: next, stage: stage)
        } catch {
            try? FileManager.default.removeItem(at: stage)
            throw error
        }
    }

    /// 两个 App 对调，再留一个小脚本：等这个进程退出就打开新的，一分钟没开起来就换回旧的。调用之后要马上退出
    public func replace(with next: Unpacked, pending: URL, process: Int32 = getpid(), patience: Int = 60) throws {
        try Data().write(to: pending)
        guard renamex_np(next.app.path, app.path, UInt32(RENAME_SWAP)) == 0 else {
            let reason = String(cString: strerror(errno))
            try? FileManager.default.removeItem(at: pending)
            throw Broken("换不上去：\(reason)")
        }
        let helper = Process()
        helper.executableURL = URL(fileURLWithPath: "/bin/sh")
        helper.arguments = ["-c", Self.script, "linzhuo-update", "\(process)", app.path, next.app.path, next.stage.path, pending.path, "\(patience * 2)"]
        helper.standardInput = FileHandle.nullDevice
        helper.standardOutput = FileHandle.nullDevice
        helper.standardError = FileHandle.nullDevice
        do { try helper.run() } catch {
            _ = renamex_np(next.app.path, app.path, UInt32(RENAME_SWAP))
            try? FileManager.default.removeItem(at: pending)
            throw error
        }
    }

    private static let script = """
    while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
    /usr/bin/open -g "$2"
    i=0
    while [ -e "$5" ] && [ $i -lt "$6" ]; do sleep 0.5; i=$((i + 1)); done
    if [ -e "$5" ]; then
      rm -f "$5"
      if mv "$2" "$4/failed.app"; then mv "$3" "$2" || mv "$4/failed.app" "$2"; fi
      /usr/bin/open -g "$2"
    fi
    if [ -e "$2" ]; then rm -rf "$4"; fi
    """
}
