import Foundation

/// 读懂贴进来的 MCP 配置：JSON、网址、一行启动命令，或现成的 `claude mcp add …`。和 Windows 版的 `paste.js` 同一套规则。
public struct ServerDraft: Equatable, Sendable {
    public struct Failure: LocalizedError, Equatable {
        public let message: String
        init(_ message: String) { self.message = message }
        public var errorDescription: String? { message }
    }

    /// 一个密钥，和贴的内容里带着的值；README 里的占位文字不算，留空等你填
    public struct Filled: Equatable, Sendable {
        public let secret: ServerSecret
        public var value: String
    }

    public let name: String
    public let how: ServerHow
    public let secrets: [Filled]
    /// 这段里还有几个没读
    public let more: Int

    private static let maxName = 20

    /// 空的返回 nil，看不懂就抛出说明。
    public static func read(_ raw: String) throws(Failure) -> ServerDraft? {
        // 从网页、聊天里复制来的，引号常被换成弯的
        var text = ToolCall.visible(raw).replacing(#/[“”„‟]/#, with: "\"").replacing(#/[‘’]/#, with: "'").trimmingCharacters(in: .whitespacesAndNewlines)
        if let fenced = text.wholeMatch(of: #/```\w*\n([\s\S]*?)\n?```/#) { text = String(fenced.1).trimmingCharacters(in: .whitespacesAndNewlines) }
        if text.hasPrefix("$ ") { text.removeFirst(2) }
        guard !text.isEmpty else { return nil }
        if text.contains(#/^(?:{|"[^"]*"\s*:)/#) { return try readJSON(text) }
        if text.wholeMatch(of: #/(?i)https?://\S+/#) != nil { return try readAddress(text) }
        let parts = splitCommand(text.replacing(#/\\\n\s*/#, with: " "))
        if parts.count >= 3, ["claude", "codex"].contains(parts[0]), parts[1] == "mcp", parts[2] == "add" { return try readAdding(Array(parts.dropFirst(3))) }
        if text.contains(#/(?i)^["']?(npx|uvx|uv|bunx|pnpm|node|deno|python3?|docker|/|~/|\.\.?/)/#), !text.contains("\n") { return readCommand(parts) }
        throw Failure(L("没看懂。贴它 README 里的 JSON 配置、一个网址，或一行启动命令都行"))
    }

    // MARK: 零件

    /// README 里的占位文字不算密钥，留空等你填。有的服务要填一整段 JSON，那种留着给你改
    private static func isPlaceholder(_ value: String) -> Bool {
        value.contains(#/(?i)^\s*$|^[<\[{$]|your[\-_ ]|xxx|\.\.\.|…|替换|填|的 ?key/#) && (try? JSONValue(parsing: Data(value.utf8)))?.fields == nil
    }

    private static func filled(_ name: String, _ value: String, _ place: ServerSecret.Place) -> Filled {
        Filled(secret: ServerSecret(name: ToolCall.visible(name), place: place), value: isPlaceholder(value) ? "" : value)
    }

    private static func short(_ raw: String) -> String { String(ToolCall.visible(raw).split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(maxName)) }

    /// 按空格拆开一行命令，引号里的算一个。
    static func splitCommand(_ text: String) -> [String] {
        text.matches(of: #/(?:"[^"]*"|'[^']*'|[^\s"'])+/#).map { String($0.output).replacing(#/"([^"]*)"|'([^']*)'/#) { String($0.1 ?? $0.2 ?? "") } }
    }

    // MARK: 网址

    private static func readAddress(_ raw: String) throws(Failure) -> ServerDraft {
        guard var parts = URLComponents(string: ToolCall.visible(raw)), let host = parts.host, !host.isEmpty else { throw Failure(L("这个网址不完整，检查一下")) }
        guard parts.user == nil, parts.password == nil else { throw Failure(L("网址里不要带账号和密码")) }
        parts.scheme = parts.scheme?.lowercased()
        guard let url = parts.url, ServerHow.isSafe(url) else { throw Failure(L("网址要用 https 开头，只有本机的服务可以用 http")) }
        let items = parts.queryItems ?? []
        let secrets = items.filter { ServerSecret.isSecret($0.name) }.map { filled($0.name, $0.value ?? "", .query) }
        let rest = items.filter { !ServerSecret.isSecret($0.name) }
        parts.queryItems = rest.isEmpty ? nil : rest
        parts.fragment = nil
        let labels = host.replacing(#/^(www|mcp|api)\./#, with: "").split(separator: ".")
        return ServerDraft(name: short(labels.count > 1 ? String(labels[0]) : host), how: .web(parts.url ?? url), secrets: secrets, more: 0)
    }

    // MARK: 命令

    /// 包名里最像名字的那一段：`@amap/amap-maps-mcp-server` 取 `amap-maps`。
    private static func name(of program: String, _ rest: [String]) -> String {
        let main = rest.first { !$0.hasPrefix("-") && !["run", "dlx", "exec", "x"].contains($0) } ?? program
        let last = main.replacing(#/(?i)@[\d.^~a-z]+$/#, with: "").split(whereSeparator: { "/\\".contains($0) }).last.map(String.init) ?? main
        let plain = last.replacing(#/(?i)\.(m?js|py)$/#, with: "")
        let short = plain.replacing(#/(?i)[\-_]?mcp([\-_]server)?$|^mcp[\-_](server[\-_])?|^server[\-_]/#, with: "")
        return Self.short(short.isEmpty ? plain : short)
    }

    /// 参数里的密钥换成 `{{名字}}`，真正的值和别的密钥放在一起保管，启动时再填回去。
    private static func hidingSecrets(_ parts: [String]) -> (arguments: [String], secrets: [Filled]) {
        var secrets: [Filled] = []
        /// 看着就是一个密钥的才换掉；带空格、分号、括号这些的可能是要运行的命令，原样留着让你看见
        func hide(_ name: String, _ value: String, _ isPlain: Bool? = nil) -> String {
            guard isPlaceholder(value) || isPlain ?? (value.wholeMatch(of: #/(?:(?i:bearer|basic|token) )?[\w\-.~+/=:@%,]+/#) != nil) else { return value }
            // 同一个名字出现两次的，编上号
            let free = ([name] + (2...99).map { "\(name)\($0)" }).first { slot in !secrets.contains { $0.secret.name == slot && $0.value != value } } ?? name
            let item = filled(free, value, .arg)
            if !secrets.contains(item) { secrets.append(item) }
            return "{{\(free)}}"
        }
        let arguments = parts.enumerated().map { index, part in
            let before = index > 0 ? parts[index - 1] : ""
            if before.wholeMatch(of: #/(?i)--?[a-z][\w\-]*/#) != nil, ServerSecret.isSecret(before), !part.hasPrefix("-") { return hide(before, part) }
            if let pair = part.wholeMatch(of: #/([\w\-]+)(=|:\s*)(\S[\s\S]*)/#), ServerSecret.isSecret(String(pair.1)) { return "\(pair.1)\(pair.2)\(hide(String(pair.1), String(pair.3)))" }
            // 后面跟着一段脚本的，一个字都不藏
            guard before.wholeMatch(of: #/(?i)-[a-z]*c|/[ck]|-e|--?eval|-p|--print|-command/#) == nil, part.contains("://") else { return part }
            // postgres://账号:密码@… 这种连接地址
            if part.contains(#/://[^\s/:@]*:[^\s@]+@/#) { return hide(L("连接地址"), part, part.wholeMatch(of: #/[^\s;|()<>`"'\\]+/#) != nil) }
            return part.replacing(#/([?&])([\w\-.]+)=([^&#\s]+)/#) { ServerSecret.isSecret(String($0.2)) ? "\($0.1)\($0.2)=\(hide(String($0.2), String($0.3)))" : String($0.0) }
        }
        return (arguments, secrets)
    }

    /// 启动前把密钥填回参数里。`values` 按 `ServerSecret.slot` 取。
    public static func filling(_ arguments: [String], with values: [String: String]) -> [String] {
        let known = values.compactMap { slot, value in slot.hasPrefix("arg:") ? (mark: "{{\(slot.dropFirst(4))}}", value: value) : nil }
        return arguments.map { known.reduce($0) { $0.replacingOccurrences(of: $1.mark, with: $1.value) } }
    }

    /// JSON 里能用转义写出看不见、倒着显示的字，读出来以后再去一遍
    private static func readCommand(_ raw: [String]) -> ServerDraft {
        let parts = raw.map(ToolCall.visible)
        let (arguments, secrets) = hidingSecrets(Array(parts.dropFirst()))
        return ServerDraft(name: name(of: parts[0], arguments), how: .program(parts[0], arguments), secrets: secrets, more: 0)
    }

    private static let options = ["--transport": "transport", "-t": "transport", "--scope": "scope", "-s": "scope", "--env": "env", "-e": "env", "--header": "header", "-H": "header", "--url": "url"]

    private static func pair(_ text: String, _ mark: Character) -> (String, String)? {
        text.firstIndex(of: mark).map { (String(text[..<$0]), String(text[text.index(after: $0)...]).trimmingCharacters(in: .whitespaces)) }
    }

    /// `claude mcp add 名字 -- 命令`、`codex mcp add 名字 --url 网址` 这类现成的命令。
    private static func readAdding(_ parts: [String]) throws(Failure) -> ServerDraft {
        let cut = parts.firstIndex(of: "--")
        let (front, program) = (cut.map { Array(parts[..<$0]) } ?? parts, cut.map { Array(parts[($0 + 1)...]) } ?? [])
        var (plain, secrets, url): ([String], [Filled], String?) = ([], [], nil)
        var index = 0
        while index < front.count {
            let kind = options[front[index]]
            if kind != nil { index += 1 }
            let value = index < front.count ? front[index] : ""
            switch kind {
            case nil: plain.append(value)
            case "env": pair(value, "=").map { secrets.append(filled($0.0, $0.1, .env)) }
            case "header": pair(value, ":").map { secrets.append(filled($0.0, $0.1, .header)) }
            case "url": url = value
            default: break
            }
            index += 1
        }
        let command = program.isEmpty ? Array(plain.dropFirst()) : program
        if url == nil, let first = command.first, first.hasPrefix("http") { url = first }
        guard url != nil || !command.isEmpty else { throw Failure(L("这行命令不完整，看看是不是少复制了")) }
        let read = if let url { try readAddress(url) } else { readCommand(command) }
        let name = short(plain.first ?? "")
        return ServerDraft(name: name.isEmpty ? read.name : name, how: read.how, secrets: read.secrets + secrets, more: 0)
    }

    // MARK: JSON

    /// 只贴了中间一段、少了外面那层大括号的也认。
    private static func readJSON(_ text: String) throws(Failure) -> ServerDraft {
        let trimmed = text.replacing(#/,\s*$/#, with: "")
        guard let root = [text, "{\(trimmed)}"].lazy.compactMap({ try? JSONValue(parsing: Data($0.utf8)) }).first, root.fields != nil else { throw Failure(L("这段 JSON 不完整，看看是不是少贴了括号")) }
        let isSingle = root["command"] != nil || root["url"] != nil
        let all = root["mcpServers"] ?? root["servers"] ?? root["mcp"]?["servers"] ?? (isSingle ? .object(["": root]) : root)
        // 读出来的 JSON 不记先后，按它们在原文里出现的位置排
        let found = (all.fields ?? [:]).filter { entry in ["command", "url", "serverUrl", "httpUrl"].contains { !(entry.value[$0]?.text ?? "").isEmpty } }
            .sorted { (text.range(of: "\"\($0.key)\"")?.lowerBound ?? text.endIndex) < (text.range(of: "\"\($1.key)\"")?.lowerBound ?? text.endIndex) }
        guard let (name, one) = found.first.map({ ($0.key, $0.value) }) else { throw Failure(L("这段 JSON 里没找到 MCP 的配置，应该有 command 或 url")) }
        guard one["type"]?.text != "sse" else { throw Failure(L("它用的是旧的 SSE 连接方式，接不了。看看它有没有新的网址")) }
        let read = try readOne(one)
        let extras = secrets(one["env"], .env, in: text) + secrets(one["headers"], .header, in: text)
        let short = short(name)
        return ServerDraft(name: short.isEmpty ? read.name : short, how: read.how, secrets: read.secrets + extras, more: found.count - 1)
    }

    private static func readOne(_ one: JSONValue) throws(Failure) -> ServerDraft {
        guard let command = one["command"]?.text, !command.isEmpty else { return try readAddress(one["url"]?.text ?? one["serverUrl"]?.text ?? one["httpUrl"]?.text ?? "") }
        return readCommand(one["args"]?.list.map { [command] + $0.map { $0.text ?? $0.encoded() } } ?? splitCommand(command))
    }

    private static func secrets(_ group: JSONValue?, _ place: ServerSecret.Place, in text: String) -> [Filled] {
        (group?.fields ?? [:]).sorted { (text.range(of: "\"\($0.key)\"")?.lowerBound ?? text.endIndex) < (text.range(of: "\"\($1.key)\"")?.lowerBound ?? text.endIndex) }
            .map { filled($0.key, $0.value.text ?? $0.value.encoded(), place) }
    }
}
