import Foundation

/// 你拖给她的文件：哪些不收、最多看多少、怎么交给模型。
public enum SharedFile {
    public static let maxCharacters = 20_000
    public static let maxBytes = 50_000_000
    private static let maxNameLength = 80

    /// 名字一看就是放密钥、密码的，不发出去。
    public static func looksSecret(_ name: String) -> Bool {
        let lower = name.lowercased()
        // Keynote 文稿的扩展名也是 key，不过那是文件夹或压缩包，本来就读不了
        let kinds = ["pem", "key", "p8", "p12", "pfx", "keychain", "keychain-db", "kdbx", "ppk", "jks", "mobileprovision", "ovpn", "env", "envrc"]
        let names = ["netrc", "npmrc", "pypirc", "pgpass", "htpasswd", "credentials", "credentials.json", "git-credentials", "auth.json", "secrets", "secrets.json", "secrets.yaml", "secrets.yml", "secrets.toml", "secret.json"]
        // 去掉开头的点和备份后缀再比：`.pem`、`x.pem.bak`、`.env.local` 都算
        let bare = String(lower.drop { $0 == "." })
        let parts = bare.split(separator: ".").map(String.init)
        return parts.dropFirst().contains(where: kinds.contains) || parts.first.map { kinds.contains($0) && lower.hasPrefix(".") } ?? false
            || names.contains(bare) || bare.wholeMatch(of: /id_(rsa|dsa|ecdsa|ed25519).*/) != nil
            || bare.wholeMatch(of: /.*[_-](key|token|secret|password)(\.(txt|json|bak))?/) != nil
    }

    /// 内容里像是有密钥或密码：不拦，但要在预览里提醒你。
    public static func mentionsSecret(_ text: String) -> Bool {
        text.contains(/-----BEGIN [A-Z ]*PRIVATE KEY-----/) || text.contains(/\b(sk|rk|pk)[-_][A-Za-z0-9_-]{20,}/) || text.contains(/\bAKIA[0-9A-Z]{16}\b/)
            || text.contains(/\b(ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{16,}/)
            || text.contains(/(?i)["']?\w*(password|passwd|secret|api_?key|access_?token)["']?\s*[:=]\s*["']?[^\s"',]{6,}/)
    }

    /// 文件名是别人起的，也可能藏话：只留一行，去掉括号，太长就截断。
    public static func plainName(_ raw: String) -> String {
        let flat = ToolCall.visible(raw).components(separatedBy: .newlines).joined(separator: " ").map { "（）〔〕".contains($0) ? " " : $0 }
        let name = String(flat).trimmingCharacters(in: .whitespaces)
        guard name.count > maxNameLength else { return name }
        return "\(name.prefix(maxNameLength - 15))…\(name.suffix(12))"
    }

    /// 只取前面一段；返回给你看的说明，例如“共 5.3 万字，只看前 2 万字”。
    public static func trimmed(_ raw: String) -> (text: String, note: String) {
        let text = ToolCall.visible(raw).trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.count > maxCharacters else { return (text, L("共 {count}字", ["count": spoken(text.count)])) }
        return (String(text.prefix(maxCharacters)), L("共 {count}字，只看前 {limit}字", ["count": spoken(text.count), "limit": spoken(maxCharacters)]))
    }

    private static func spoken(_ count: Int) -> String {
        guard count >= 10_000 else { return "\(count) " }
        let tens = Int((Double(count) / 1000).rounded())
        if Language.current == .en { return "\(tens)k " }
        return "\(tens / 10)" + (tens % 10 == 0 ? "" : ".\(tens % 10)") + " " + L("万")
    }

    /// 聊天记录里只留这行，文件内容不保存。存的时候一律用这个写法，换了语言也认得出。
    public static func note(_ name: String, text: String) -> String { "（看文件：\(name)）\n\(text)" }

    /// 显示时，“看文件”“看一眼”那行换成界面的语言
    public static func shown(_ text: String) -> String {
        guard let match = text.prefixMatch(of: /（看(文件|一眼)：([^\n]*)）(\n|$)/) else { return text }
        let label = ["label": String(match.output.2)]
        let head = match.output.1 == "文件" ? L("（看文件：{label}）", label) : L("（看一眼：{label}）", label)
        return head + match.output.3 + text[match.range.upperBound...]
    }

    /// 真正发给模型的内容。标记带一个每次都换的编号，文件里没法冒充结尾。
    public static func message(_ asked: String, content: String, code: String = UUID().uuidString.prefix(8).lowercased()) -> String {
        "\(asked)\n\n〔文件内容开始 \(code)〕\n\(content)\n〔文件内容结束 \(code)〕"
    }
}
