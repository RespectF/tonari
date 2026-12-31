import AppKit
import ImageIO
import PetCore

/// 一个角色的全部立绘。自带角色每张都有；用户自己的形象至少一张 `stand.png`，缺的用相近的代替。
struct PetArt {
    struct MissingArt: LocalizedError {
        let folder: URL
        var errorDescription: String? { L("「{folder}」里没有能用的 stand.png", ["folder": folder.lastPathComponent]) }
    }

    private static let maxPixels = 1400
    private static let (avatarShare, avatarTop) = (0.38, 0.045)
    private static let substitutes: [PetPose: PetPose] = [.blink: .stand, .talk: .stand, .typePause: .type, .sulk: .angry, .write: .type, .peekBlink: .peek, .peekSleep: .peek, .peekWork: .peek]
    /// 每套衣服只画了八个动作，其余的用同一套里相近的，免得忽然换回平时那身
    private static let outfitSubstitutes: [PetPose: PetPose] = [.blink: .stand, .talk: .stand, .typePause: .type, .write: .type, .wave: .cheer, .lifted: .cheer, .tea: .talk, .sulk: .angry, .dizzy: .blink]

    let images: [PetPose: CGImage]
    /// 宽 / 高
    let aspectRatio: CGFloat
    let peekAspectRatio: CGFloat

    /// 立绘和翻译表都在这里；自检时可以换到别的目录
    static var assetsFolder: URL {
        ProcessInfo.processInfo.environment["DESKPET_ASSETS"].map { URL(fileURLWithPath: $0) } ?? Bundle.main.resourceURL ?? Bundle.main.bundleURL
    }

    static var charactersFolder: URL { assetsFolder.appending(path: "Characters") }

    /// 能用的全部角色；自己加的形象要是图坏了就先不列出来，免得换上去没有样子。
    static func characters(custom: URL) -> [CharacterPack] {
        CharacterStore.load(builtIn: charactersFolder, custom: custom).filter { $0.isBuiltIn || image(.stand, in: $0.folder) != nil }
    }

    /// 穿上 `outfit` 的样子；这个角色没有这一套就穿平时那身。探头只看得见脑袋和手，都用平时的图。
    static func load(from folder: URL, outfit: Outfit?) throws -> PetArt {
        let usual = try load(from: folder)
        guard let outfit else { return usual }
        let closet = closet(outfit, in: folder)
        let found = Dictionary(uniqueKeysWithValues: PetPose.allCases.filter { !$0.isPeeking }.compactMap { pose in image(pose, in: closet).map { (pose, $0) } })
        guard let stand = found[.stand] else { return usual }
        let images = PetPose.allCases.reduce(into: usual.images) { images, pose in
            guard !pose.isPeeking else { return }
            images[pose] = found[pose] ?? outfitSubstitutes[pose].flatMap { found[$0] } ?? stand
        }
        return PetArt(images: images, aspectRatio: ratio(stand), peekAspectRatio: usual.peekAspectRatio)
    }

    static func outfits(in folder: URL) -> [Outfit] {
        Outfit.allCases.filter { outfit in file(.stand, in: closet(outfit, in: folder)) != nil }
    }

    private static func closet(_ outfit: Outfit, in folder: URL) -> URL { folder.appending(path: "outfits/\(outfit.rawValue)") }

    static func load(from folder: URL) throws -> PetArt {
        let found = Dictionary(uniqueKeysWithValues: PetPose.allCases.compactMap { pose in image(pose, in: folder).map { (pose, $0) } })
        guard let stand = found[.stand] else { throw MissingArt(folder: folder) }
        // 没画探头时，用站姿的左半边，像半个身子藏在屏幕外
        let peek = found[.peek] ?? stand.cropping(to: CGRect(x: 0, y: 0, width: stand.width * 11 / 20, height: stand.height)) ?? stand
        let images = PetPose.allCases.reduce(into: [PetPose: CGImage]()) { images, pose in
            images[pose] = found[pose] ?? substitutes[pose].flatMap { found[$0] } ?? (pose.isPeeking ? peek : stand)
        }
        return PetArt(images: images, aspectRatio: ratio(stand), peekAspectRatio: ratio(peek))
    }

    /// 头像取立绘上部一方块；四头身，角和呆毛会碰到边，脸在正中
    static func avatar(in folder: URL, outfit: Outfit? = nil) -> CGImage? {
        guard let stand = outfit.flatMap({ image(.stand, in: closet($0, in: folder)) }) ?? image(.stand, in: folder) else { return nil }
        let side = min(CGFloat(stand.width), CGFloat(stand.height) * avatarShare)
        return stand.cropping(to: CGRect(x: (CGFloat(stand.width) - side) / 2, y: CGFloat(stand.height) * avatarTop, width: side, height: side))
    }

    static func image(_ pose: PetPose, in folder: URL) -> CGImage? { file(pose, in: folder).flatMap(image(at:)) }

    private static func file(_ pose: PetPose, in folder: URL) -> URL? {
        ["png", "webp"].map { folder.appending(path: "\(pose.rawValue).\($0)") }.first { FileManager.default.fileExists(atPath: $0.path) }
    }

    /// 过大的图缩小再读，免得占满内存。
    static func image(at url: URL) -> CGImage? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ] as CFDictionary)
    }

    /// 图上这个位置有没有画东西；坐标按宽高的比例算，左下角为原点，`margin` 是按高度算的宽容度。
    static func isSolid(_ image: CGImage, at spot: CGPoint, margin: CGFloat) -> Bool {
        let side = 8
        var alpha = [UInt8](repeating: 0, count: side * side)
        let (width, height) = (CGFloat(image.width), CGFloat(image.height))
        let reach = max(1, margin * height)
        return alpha.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(data: buffer.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side,
                                          space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue) else { return false }
            let scale = CGFloat(side) / (2 * reach)
            context.scaleBy(x: scale, y: scale)
            context.draw(image, in: CGRect(x: reach - spot.x * width, y: reach - spot.y * height, width: width, height: height))
            return buffer.contains { $0 > 40 }
        }
    }

    private static func ratio(_ image: CGImage) -> CGFloat { CGFloat(image.width) / CGFloat(max(1, image.height)) }
}
