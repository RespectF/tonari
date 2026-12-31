import Foundation
import Synchronization

/// 用网址连的 MCP 服务。
final class WebWire: ServerWire {
    private struct State {
        var isOpen = true
        /// 旧版握手后，每次都要带上谈好的版本和它给的会话号
        var version: String?
        var session: String?
    }

    /// 它一直说“还在办”的话，最多等这么久
    private static let longest: TimeInterval = 300
    private static let maxError = 4096

    private let url: URL
    private let headers: [String: String]
    private let network: URLSession
    private let state = Mutex(State())

    var isOpen: Bool { state.withLock { $0.isOpen } }

    /// `values` 是密钥，按 `ServerSecret.slot` 取
    init(url: URL, secrets: [ServerSecret], values: [String: String]) {
        let given = { (place: ServerSecret.Place) in secrets.filter { $0.place == place }.compactMap { item in values[item.slot].map { (item.name, $0.trimmingCharacters(in: .whitespacesAndNewlines)) } }.filter { !$0.1.isEmpty } }
        self.url = Self.adding(given(.query), to: url)
        headers = Dictionary(given(.header).map { ($0, Self.withScheme($0, $1)) }) { $1 }
        // 不留缓存和 Cookie
        let setting = URLSessionConfiguration.ephemeral
        setting.timeoutIntervalForResource = Self.longest
        network = URLSession(configuration: setting, delegate: SameSite(), delegateQueue: nil)
    }

    private static func adding(_ items: [(String, String)], to url: URL) -> URL {
        guard !items.isEmpty, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url }
        parts.queryItems = (parts.queryItems ?? []).filter { old in !items.contains { $0.0 == old.name } } + items.map { URLQueryItem(name: $0, value: $1) }
        // 网址里的加号会被当成空格
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return parts.url ?? url
    }

    /// 只贴了令牌的，补上前面的 Bearer
    private static func withScheme(_ name: String, _ value: String) -> String { name.lowercased() == "authorization" && !value.contains(where: \.isWhitespace) ? "Bearer \(value)" : value }

    func settle(on version: String) { state.withLock { $0.version = version } }

    // MARK: 说

    func ask(_ request: OutsideTalk.Request, timeout: Duration) async throws -> JSONValue {
        guard isOpen else { throw LinkError(.unreachable, "closed") }
        do {
            let (bytes, response) = try await network.bytes(for: post(request.body, request.headers, timeout: timeout))
            guard response.statusCode == 200 else { throw try await Self.refusal(response.statusCode, bytes) }
            if request.method == "initialize", let session = response.value(forHTTPHeaderField: "Mcp-Session-Id") { state.withLock { $0.session = session } }
            let isStream = response.value(forHTTPHeaderField: "Content-Type")?.lowercased().hasPrefix("text/event-stream") == true
            return try await isStream ? answer(to: request.id, in: bytes) : Self.answer(to: request.id, OutsideTalk.read(try await Self.body(bytes, limit: maxWireBytes)))
        } catch { throw Self.explain(error) }
    }

    func tell(_ note: JSONValue) async throws {
        guard isOpen else { throw LinkError(.unreachable, "closed") }
        do {
            let (bytes, response) = try await network.bytes(for: post(note, [:], timeout: .seconds(30)))
            guard 200..<300 ~= response.statusCode else { throw try await Self.refusal(response.statusCode, bytes) }
        } catch { throw Self.explain(error) }
    }

    private func post(_ body: JSONValue, _ more: [String: String], timeout: Duration) -> URLRequest {
        var request = URLRequest(url: url, timeoutInterval: Double(timeout.components.seconds) + Double(timeout.components.attoseconds) / 1e18)
        request.httpMethod = "POST"
        request.httpBody = Data(body.encoded().utf8)
        for (name, value) in headers.merging(more, uniquingKeysWith: { $1 }) { request.setValue(value, forHTTPHeaderField: name) }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json, text/event-stream", forHTTPHeaderField: "Accept")
        let (version, session) = state.withLock { ($0.version, $0.session) }
        if let version { request.setValue(version, forHTTPHeaderField: "MCP-Protocol-Version") }
        if let session { request.setValue(session, forHTTPHeaderField: "Mcp-Session-Id") }
        return request
    }

    // MARK: 听

    private static func body(_ bytes: URLSession.AsyncBytes, limit: Int) async throws -> Data {
        var data = Data()
        for try await byte in bytes {
            guard data.count < limit else { throw LinkError(.refused, "too large") }
            data.append(byte)
        }
        return data
    }

    /// 事件流里可能先来几条别的，等到我们要的那条
    private func answer(to id: Int, in bytes: URLSession.AsyncBytes) async throws -> JSONValue {
        var (lines, line, total) = (EventLines(), Data(), 0)
        for try await byte in bytes {
            total += 1
            guard total <= maxWireBytes else { throw LinkError(.refused, "too large") }
            guard byte == 0x0A else { line.append(byte); continue }
            if line.last == 0x0D { line.removeLast() }
            let message = lines.take(String(decoding: line, as: UTF8.self))
            line = Data()
            if case let .asking(id, method) = message { try? await tell(OutsideTalk.reply(to: id, method: method)) }
            else if message?.id == id { return try Self.answer(to: id, message) }
        }
        // 有的不写结尾的空行就断开
        _ = lines.take(String(decoding: line, as: UTF8.self))
        guard let message = lines.take(""), message.id == id else { throw LinkError(.unreachable, "stream ended") }
        return try Self.answer(to: id, message)
    }

    private static func answer(to id: Int, _ message: OutsideTalk.Incoming?) throws -> JSONValue {
        switch message {
        case let .answer(got, result) where got == id: return result
        case let .refusal(_, refusal): throw LinkError(.refused, refusal.message)
        // 打开的是个普通网页
        default: throw LinkError(.nothing)
        }
    }

    private static func refusal(_ status: Int, _ bytes: URLSession.AsyncBytes) async throws -> LinkError {
        if [401, 403].contains(status) { return LinkError(.locked) }
        if [404, 405].contains(status) { return LinkError(.nothing) }
        var start = Data()
        for try await byte in bytes.prefix(maxError) { start.append(byte) }
        let said = (try? JSONValue(parsing: start))?["error"]?["message"]?.text
        return LinkError(400..<500 ~= status ? .refused : .unreachable, said ?? "HTTP \(status)")
    }

    private static func explain(_ error: any Error) -> any Error {
        if error is LinkError || error is CancellationError { return error }
        switch (error as? URLError)?.code {
        case .cancelled: return CancellationError()
        case .timedOut: return LinkError(.slow)
        default: return LinkError(.unreachable, error.localizedDescription)
        }
    }

    // MARK: 停

    /// 等没人用了才收摊：收了摊再发请求，系统会直接让 App 崩掉
    deinit { network.finishTasksAndInvalidate() }

    /// 旧版的会话要说一声才算结束，不等回答
    func close() {
        let session = state.withLock { state in defer { state.isOpen = false }; return state.isOpen ? state.session : nil }
        guard session != nil else { return }
        var request = post(.null, [:], timeout: .seconds(5))
        (request.httpMethod, request.httpBody) = ("DELETE", nil)
        network.dataTask(with: request).resume()
    }

    /// 只跟着跳到同一个网站，免得密钥和内容被带去别处；会把发送变成读取的那种跳转也不跟。
    private final class SameSite: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
            guard [307, 308].contains(response.statusCode), let old = task.currentRequest, let (from, to) = old.url.flatMap({ from in request.url.map { (from, $0) } }), Self.origin(from) == Self.origin(to) else { return nil }
            // 系统会把部分请求头去掉，用原来那份，只换地址
            var next = old
            next.url = to
            return next
        }

        private static func origin(_ url: URL) -> [String?] { [url.scheme, url.host(), "\(url.port ?? (url.scheme == "https" ? 443 : 80))"] }
    }
}

extension URLSession {
    fileprivate func bytes(for request: URLRequest) async throws -> (URLSession.AsyncBytes, HTTPURLResponse) {
        let (bytes, response): (URLSession.AsyncBytes, URLResponse) = try await bytes(for: request, delegate: nil)
        guard let http = response as? HTTPURLResponse else { throw LinkError(.nothing) }
        return (bytes, http)
    }
}

extension OutsideTalk.Incoming {
    fileprivate var id: Int? {
        switch self {
        case let .answer(id, _), let .refusal(id, _): id
        case .asking, .progress, .notice: nil
        }
    }
}
