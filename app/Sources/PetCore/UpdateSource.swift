import Foundation

/// 真的去 GitHub 问、下载，再换掉自己
public struct UpdateSource: UpdateWork {
    private struct Refused: Error { let status: Int }

    private let swap: AppSwap
    private let latestURL: URL
    private let downloads: String

    /// `latest`、`downloads` 只有开发自检时才换成别的
    public init(swap: AppSwap, latest: URL = AppRelease.latest, downloads: String = AppRelease.downloads) { (self.swap, latestURL, self.downloads) = (swap, latest, downloads) }

    public func latest() async throws -> AppRelease? {
        var request = URLRequest(url: latestURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession(configuration: .ephemeral).data(for: request)
        try Self.check(response)
        return AppRelease(try JSONValue(parsing: data), downloads: downloads)
    }

    /// 下到自己名下的临时文件。一分钟一个字节都没来，当断了
    public func download(_ release: AppRelease, progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        try await withCheckedThrowingContinuation { ended in
            let receiver = Receiver(size: release.size, progress: progress, ended: ended)
            let session = URLSession(configuration: .ephemeral, delegate: receiver, delegateQueue: nil)
            session.downloadTask(with: URLRequest(url: release.url, timeoutInterval: 60)).resume()
            session.finishTasksAndInvalidate()
        }
    }

    public func unpack(_ package: URL, version: String) async throws -> AppSwap.Unpacked { try await swap.unpack(package, version: version) }
    public func replace(with next: AppSwap.Unpacked, pending: URL) throws { try swap.replace(with: next, pending: pending) }

    private static func check(_ response: URLResponse) throws {
        if let http = response as? HTTPURLResponse, http.statusCode != 200 { throw Refused(status: http.statusCode) }
    }

    /// 收一次下载：报进度，比说好的大就不下了。系统一件一件地叫它，不会同时进来
    private final class Receiver: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
        private let size: Int
        private let progress: @Sendable (Double) -> Void
        private let ended: CheckedContinuation<URL, any Error>
        private var outcome: Result<URL, any Error> = .failure(URLError(.badServerResponse))

        init(size: Int, progress: @escaping @Sendable (Double) -> Void, ended: CheckedContinuation<URL, any Error>) { (self.size, self.progress, self.ended) = (size, progress, ended) }

        func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytes: Int64, totalBytesWritten total: Int64, totalBytesExpectedToWrite expected: Int64) {
            if total > Int64(size) { downloadTask.cancel() } else { progress(Double(total) / Double(size)) }
        }

        /// 系统给的临时文件这里一返回就没了，先挪走
        func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
            outcome = Result {
                if let response = downloadTask.response { try UpdateSource.check(response) }
                let mine = FileManager.default.temporaryDirectory.appending(path: "linzhuo-update-\(UUID().uuidString).zip")
                try FileManager.default.moveItem(at: location, to: mine)
                return mine
            }
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) { ended.resume(with: error.map { .failure($0) } ?? outcome) }
    }
}
