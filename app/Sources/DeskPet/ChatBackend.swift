import Foundation
import PetCore

/// 能陪聊的后端：本机的编程助手，或用户自己的模型接口。
@MainActor
protocol ChatBackend: AnyObject {
    var onEvent: ((StreamEvent) -> Void)? { get set }
    /// 提前准备，省掉第一句话的等待；不消耗额度。`systemPrompt` 只在开始新对话时用到。
    func warmUp(systemPrompt: () -> String) throws
    func send(_ text: String, jpeg: Data?, systemPrompt: () -> String) throws
    /// 正在用工具或等你确认时没有文字输出，重新计时，免得被当成超时。
    func keepAlive()
    func shutdown()
}

@MainActor
enum ChatBackends {
    /// `tools` 为 nil 时只会聊天，什么都动不了。
    static func make(_ brain: BrainConfig, paths: PetPaths, tools: ToolHost?, onRefused: (() -> Void)? = nil) -> any ChatBackend {
        guard brain.kind == .api else { return ChatEngine(brain: brain, paths: paths, tools: tools) }
        let engine = APIEngine(brain: brain, tools: tools)
        engine.onRefused = onRefused
        engine.onUsage = { UsageKeeper.add($0, to: paths) }
        return engine
    }
}
