import AppKit
import PetCore

/// 右键菜单：只放随手要用的，其余的开关都在设置的「日常」里。
@MainActor
final class PetMenu: NSObject {
    private let controller: PetController

    init(controller: PetController) { self.controller = controller }

    func build() -> NSMenu {
        controller.refreshCloset()
        let menu = NSMenu()
        if let festival = Festival.on(controller.clock()) {
            menu.addItem(item(L("再过一次{festival}", ["festival": festival.name]), "party.popper", #selector(replayFestival)))
            menu.addItem(.separator())
        }
        menu.addItem(item(L("聊天"), "bubble.left.and.text.bubble.right", #selector(openChat)))
        menu.addItem(item(L("给她看一个文件…"), "paperclip", #selector(chooseFile)))
        menu.addItem(item(controller.diary.hasUnread ? L("看她的日记（有新的一篇）") : L("看她的日记"), "book.closed", #selector(openDiary)))
        menu.addItem(.separator())
        menu.addItem(submenu(L("换人"), "person.2", makePeopleMenu()))
        if !controller.closet.isEmpty { menu.addItem(submenu(L("换装"), "tshirt", makeClosetMenu())) }
        menu.addItem(submenu(L("大小"), "arrow.up.left.and.arrow.down.right", makeSizeMenu()))
        menu.addItem(.separator())
        menu.addItem(item(L("安静一会儿（不主动说话）"), "moon.zzz", #selector(toggleQuiet), isOn: controller.config.quiet))
        menu.addItem(item(L("没事时躲到屏幕边上"), "rectangle.righthalf.inset.filled.arrow.right", #selector(toggleHide), isOn: controller.config.autoHide))
        menu.addItem(.separator())
        menu.addItem(item(L("设置…"), "gearshape", #selector(openSettings)))
        menu.addItem(item(L("退出邻桌"), "power", #selector(quit)))
        return menu
    }

    private func makePeopleMenu() -> NSMenu {
        let menu = NSMenu()
        for (index, pack) in controller.packs.enumerated() {
            let entry = item(pack.sheet(with: controller.config.changes[pack.id]).name, nil, #selector(switchCharacter(_:)), isOn: pack.id == controller.config.character)
            entry.tag = index
            menu.addItem(entry)
        }
        menu.addItem(.separator())
        menu.addItem(item(L("用自己的图…"), nil, #selector(openSettings)))
        return menu
    }

    /// 只列这个角色有图的衣服
    private func makeClosetMenu() -> NSMenu {
        let choice = controller.outfitChoice
        func entry(_ title: String, _ value: OutfitChoice) -> NSMenuItem {
            let entry = item(title, nil, #selector(changeOutfit(_:)), isOn: choice == value)
            entry.representedObject = value.rawValue
            return entry
        }
        let menu = NSMenu()
        menu.addItem(entry(L("自动（跟着节日、早晚和季节）"), .auto))
        menu.addItem(entry(L("平时那身"), .usual))
        menu.addItem(.separator())
        controller.closet.forEach { menu.addItem(entry($0.title, .fixed($0))) }
        return menu
    }

    private func makeSizeMenu() -> NSMenu {
        let menu = NSMenu()
        for (title, value) in PetConfig.sizes {
            let entry = item(title, nil, #selector(changeSize(_:)), isOn: controller.config.height == value)
            entry.tag = value
            menu.addItem(entry)
        }
        return menu
    }

    private func submenu(_ title: String, _ symbol: String, _ menu: NSMenu) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
        item.submenu = menu
        return item
    }

    private func item(_ title: String, _ symbol: String?, _ action: Selector, isOn: Bool = false) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        item.image = symbol.flatMap { NSImage(systemSymbolName: $0, accessibilityDescription: nil) }
        item.state = isOn ? .on : .off
        return item
    }

    @objc private func openChat() { controller.openChat() }
    @objc private func chooseFile() { controller.chooseFile() }
    @objc private func openDiary() { controller.openDiary() }
    @objc private func replayFestival() { if let festival = Festival.on(controller.clock()) { controller.celebrate(festival) } }
    @objc private func changeOutfit(_ sender: NSMenuItem) {
        guard let value = sender.representedObject as? String else { return }
        controller.wear(OutfitChoice(value))
    }
    @objc private func toggleQuiet() { controller.updateConfig { $0.quiet.toggle() } }
    @objc private func toggleHide() { controller.updateConfig { $0.autoHide.toggle() } }
    @objc private func changeSize(_ sender: NSMenuItem) { controller.updateConfig { $0.height = sender.tag } }
    @objc private func openSettings() { controller.onOpenSettings?() }
    @objc private func switchCharacter(_ sender: NSMenuItem) {
        guard controller.packs.indices.contains(sender.tag) else { return }
        controller.switchTo(controller.packs[sender.tag].id)
    }
    @objc private func quit() { controller.quitByUser() }
}
