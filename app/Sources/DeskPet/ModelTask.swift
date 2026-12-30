import Foundation
import PetCore

/// 背着聊天单独问模型一次（写日记、整理记忆），不给任何工具。
@MainActor
final class ModelTask {
    private let paths: PetPaths
    private var backend: (any ChatBackend)?

    init(paths: PetPaths) { self.paths = paths }

    var isRunning: Bool { backend != nil }

    func ask(_ text: String, system: String, brain: BrainConfig, completion: @escaping (Result<String, any Error>) -> Void) {
        stop()
        let backend = ChatBackends.make(brain, paths: paths, tools: nil)
        self.backend = backend
        backend.onEvent = { [weak self] event in
            switch event {
            case .began, .delta: return
            case let .finished(reply):
                self?.stop()
                completion(.success(reply))
            case let .failed(reason):
                self?.stop()
                completion(.failure(ToolError(reason)))
            }
        }
        do { try backend.send(text, jpeg: nil) { system } } catch {
            stop()
            completion(.failure(error))
        }
    }

    func stop() {
        backend?.shutdown()
        backend = nil
    }
}
