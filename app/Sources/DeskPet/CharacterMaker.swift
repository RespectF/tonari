import AppKit
import CoreImage
import PetCore
import UniformTypeIdentifiers
import Vision

/// 把用户挑的一张图变成新形象：没有透明底就在本机自动抠出主体，不上传。
enum CharacterMaker {
    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ text: String) { errorDescription = text }
    }

    static func create(name: String, image file: URL, brain: BrainConfig, in root: URL) throws -> String {
        guard let original = PetArt.image(at: file) else { throw Failure(L("这张图读不出来，换一张 PNG 或 JPG 试试")) }
        let figure = try hasClearCorners(original) ? original : cutOut(original)
        guard let trimmed = trim(figure) else { throw Failure(L("图里没找到人物，换一张背景干净点的试试")) }
        let id = "my-" + UUID().uuidString.lowercased().prefix(8)
        let folder = root.appending(path: id)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        guard let target = CGImageDestinationCreateWithURL(folder.appending(path: "stand.png") as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw Failure(L("新形象存不下来"))
        }
        CGImageDestinationAddImage(target, trimmed, nil)
        guard CGImageDestinationFinalize(target) else { throw Failure(L("新形象存不下来")) }
        try CharacterStore.save(CharacterSheet(name: name, tagline: L("你自己的形象"), persona: L("温和、好奇，说话自然，像认识很久的朋友。"), brain: brain), in: folder)
        return id
    }

    private static func cutOut(_ image: CGImage) throws -> CGImage {
        let handler = VNImageRequestHandler(cgImage: image)
        let request = VNGenerateForegroundInstanceMaskRequest()
        try handler.perform([request])
        guard let result = request.results?.first else { throw Failure(L("图里没找到人物，换一张背景干净点的试试")) }
        let buffer = try result.generateMaskedImage(ofInstances: result.allInstances, from: handler, croppedToInstancesExtent: true)
        let picture = CIImage(cvPixelBuffer: buffer)
        guard let cut = CIContext().createCGImage(picture, from: picture.extent) else { throw Failure(L("抠图没成功，换一张试试")) }
        return cut
    }

    /// 四个角都透明，说明已经抠好了。
    private static func hasClearCorners(_ image: CGImage) -> Bool {
        guard let alpha = alpha(of: image) else { return false }
        let (w, h) = (image.width, image.height)
        return [0, w - 1, (h - 1) * w, h * w - 1].allSatisfy { alpha[$0] < 26 }
    }

    private static func trim(_ image: CGImage) -> CGImage? {
        guard let alpha = alpha(of: image) else { return nil }
        let width = image.width
        let solid = alpha.indices.filter { alpha[$0] > 26 }
        guard let first = solid.first, let last = solid.last else { return nil }
        let columns = solid.lazy.map { $0 % width }
        guard let left = columns.min(), let right = columns.max() else { return nil }
        return image.cropping(to: CGRect(x: left, y: first / width, width: right - left + 1, height: last / width - first / width + 1))
    }

    private static func alpha(of image: CGImage) -> [UInt8]? {
        var pixels = [UInt8](repeating: 0, count: image.width * image.height)
        let isDrawn = pixels.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(data: buffer.baseAddress, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width,
                                          space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            return true
        }
        return isDrawn ? pixels : nil
    }
}
