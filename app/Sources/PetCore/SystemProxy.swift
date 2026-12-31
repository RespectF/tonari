import CFNetwork
import Foundation

/// 系统设置里的代理，换成命令行程序认的写法。共用核心自己联网，不会去看系统设置；自动代理脚本和 SOCKS 它用不了。
public enum SystemProxy {
    public static func environment(_ settings: [String: Any]? = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as? [String: Any]) -> [String: String] {
        func address(_ kind: String) -> String? {
            guard let settings, (settings["\(kind)Enable"] as? Int) == 1, let host = settings["\(kind)Proxy"] as? String, !host.isEmpty else { return nil }
            return "http://\(host.contains(":") ? "[\(host)]" : host)" + ((settings["\(kind)Port"] as? Int).map { ":\($0)" } ?? "")
        }
        let found = ["HTTP_PROXY": address("HTTP"), "HTTPS_PROXY": address("HTTPS")].compactMapValues { $0 }
        guard !found.isEmpty else { return [:] }
        let direct = ["localhost", "127.0.0.1", "::1"] + (settings?["ExceptionsList"] as? [String] ?? [])
        return found.merging(["NO_PROXY": direct.joined(separator: ",")]) { $1 }
    }
}
