import Foundation
import PetCore

/// 你在界面上点的、拖来的，从 `PetController` 里分出来。
extension PetController {
    /// 拖来或选中的文件：先放在输入框上方，你点发送才会传出去。
    func take(_ items: [DroppedItem]) {
        guard !items.isEmpty else { return }
        if bubble != .chat { openChat() }
        guard !desk.isBusy, !isReplying else { return tip(L("等这句说完再给我看")) }
        tip(nil)
        desk.read(items)
    }

    func chooseFile() { AttachmentDesk.choose(for: sheet.name) { [weak self] in self?.take([.file($0)]) } }

    func switchTo(_ id: String) {
        guard id != config.character else { return }
        var next = config
        next.character = id
        do { try apply(next) } catch { say(L("没换成，设置存不上：{reason}", ["reason": error.localizedDescription])) }
    }
}
