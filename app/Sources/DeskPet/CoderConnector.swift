import Foundation
import Observation
import PetCore

/// 一键把编程助手接上：只有你点了才运行 `connect.sh`，界面照这里的状态画。新人引导和设置里共用。
@MainActor
@Observable
final class CoderConnector {
    enum State: Equatable {
        case missing, ready, connecting, connected
        /// 刚接上，告诉你什么时候生效
        case done(String)
        case failed(String)
    }

    /// 要联网下载插件，给足时间；真卡住了也有个头
    private static let timeout: Double = 120

    let source: PluginSource
    private(set) var states: [Coder: State] = [:]
    @ObservationIgnored private let place: CoderPlace

    init(place: CoderPlace = CoderPlace(), source: PluginSource = CoderConnector.bundled) { (self.place, self.source) = (place, source) }

    static var bundled: PluginSource {
        PluginSource.locate(stamped: Bundle.main.object(forInfoDictionaryKey: "LinzhuoSource") as? String, resources: Bundle.main.resourceURL)
    }

    func state(of coder: Coder) -> State { states[coder] ?? .missing }
    var hasNone: Bool { Coder.allCases.allSatisfy { state(of: $0) == .missing } }

    /// 重新看一遍装没装、接没接；正在接的和刚有结果的不动。
    func refresh() {
        for coder in Coder.allCases {
            switch state(of: coder) {
            case .connecting, .done, .failed: continue
            case .missing, .ready, .connected:
                let next: State = !place.isInstalled(coder) ? .missing : place.isConnected(coder, plugin: source.folder) ? .connected : .ready
                if states[coder] != next { states[coder] = next }
            }
        }
    }

    func connect(_ coder: Coder) {
        guard let script = source.script, state(of: coder) != .connecting else { return }
        states[coder] = .connecting
        let program = coder == .deepseek ? nil : BrainConfig(kind: coder == .codex ? .codex : .claudeCode).executable
        Task {
            do {
                let result = try await Command.run("/bin/bash", [script, coder.rawValue], environment: ChildEnvironment.make(beside: program), timeout: Self.timeout)
                states[coder] = result.status == 0 ? .done(coder.success) : .failed(Self.reason(result))
            } catch is Command.TimedOut {
                states[coder] = .failed(L("等太久了，没做完"))
            } catch {
                states[coder] = .failed(error.localizedDescription)
            }
        }
    }

    private static func reason(_ result: Command.Output) -> String { Coder.reason(in: result.errors) ?? Coder.reason(in: result.output) ?? L("错误 {code}", ["code": "\(result.status)"]) }

    /// 截图用
    func preview(_ states: [Coder: State]) { self.states = states }
}
