import CoreGraphics
import Foundation
import Observation
import PetCore

/// 她的衣柜：有哪些衣服、现在穿哪套、头像长什么样。
@MainActor
@Observable
final class Wardrobe {
    /// 聊天窗顶上的头像，跟着衣服换
    private(set) var avatar: CGImage?
    /// 现在穿的；nil 是平时那身
    @ObservationIgnored private(set) var outfit: Outfit?
    /// 这个角色有哪些衣服
    @ObservationIgnored private(set) var closet: [Outfit] = []
    /// 换了衣服，下一句话顺便告诉她
    @ObservationIgnored private(set) var news: String?

    /// 用户可能刚往图片文件夹里加了衣服
    func refresh(_ pack: CharacterPack?) { closet = pack.map { PetArt.outfits(in: $0.folder) } ?? [] }

    /// 实际在用的选择：挑中的那套这个角色没有，就当成自动。
    func choice(_ raw: String) -> OutfitChoice {
        let choice = OutfitChoice(raw)
        guard case let .fixed(outfit) = choice, !closet.contains(outfit) else { return choice }
        return .auto
    }

    /// 换了人或加了图：重新翻一遍衣柜再穿
    func open(_ pack: CharacterPack, sheet: CharacterSheet, choice raw: String, now: Date) {
        refresh(pack)
        wear(suited(raw, now: now), of: pack, sheet: sheet)
        if outfit == nil { news = nil }
    }

    /// 该换的时候换上，返回换没换
    func change(_ pack: CharacterPack, sheet: CharacterSheet, choice raw: String, now: Date) -> Bool {
        let next = suited(raw, now: now)
        guard next != outfit else { return false }
        wear(next, of: pack, sheet: sheet)
        return true
    }

    func newsTold() { news = nil }

    private func suited(_ raw: String, now: Date) -> Outfit? { choice(raw).outfit(at: now).flatMap { closet.contains($0) ? $0 : nil } }

    private func wear(_ next: Outfit?, of pack: CharacterPack, sheet: CharacterSheet) {
        outfit = next
        avatar = PetArt.avatar(in: pack.folder, outfit: next)
        news = next.map { worn in "你现在穿着\(inSourceText { worn.title })" + (sheet.outfits[worn.rawValue].map { "（\($0)）" } ?? "") } ?? "你换回了平时那身衣服"
    }
}
