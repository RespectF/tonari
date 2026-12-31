import AppKit
import ImageIO
import PDFKit
import PetCore
import UniformTypeIdentifiers

/// 你拖过来的东西
enum DroppedItem: Sendable {
    case file(URL)
    /// 从网页、聊天软件里直接拖来的图
    case picture(Data)

    static let types: [NSPasteboard.PasteboardType] = [.fileURL, .png, .tiff]

    static func from(_ board: NSPasteboard) -> [DroppedItem] {
        let files = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        guard files.isEmpty else { return files.map(DroppedItem.file) }
        return (board.data(forType: .png) ?? board.data(forType: .tiff)).map { [.picture($0)] } ?? []
    }
}

/// 把文件变成能发给模型的文字或图片。只在本机读，发不发由你点。
enum FileReader {
    /// 纯文本只读开头这么多字节就够了
    private static let maxTextBytes = 1_000_000
    /// PDF 里取出来的字比这还少，多半是扫描件
    private static let minPDFText = 20
    private static let documents: [(type: UTType?, kind: NSAttributedString.DocumentType)] = [
        (.rtf, .rtf), (UTType(filenameExtension: "doc"), .docFormat), (UTType(filenameExtension: "docx"), .officeOpenXML), (UTType(filenameExtension: "odt"), .openDocument),
    ]

    static func read(_ item: DroppedItem) throws -> Peek {
        switch item {
        case let .picture(data):
            guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = thumbnail(source) else { throw PeekError.failed(L("这张图打不开")) }
            return try Peek(label: L("拖来的图片"), scope: nil, image: image)
        case let .file(url): return try read(url)
        }
    }

    private static func read(_ url: URL) throws -> Peek {
        let (name, file) = (SharedFile.plainName(url.lastPathComponent), url.resolvingSymlinksInPath())
        guard !SharedFile.looksSecret(url.lastPathComponent), !SharedFile.looksSecret(file.lastPathComponent) else {
            throw PeekError.failed(L("「{name}」像是放密钥的文件，发出去不安全，我不看", ["name": name]))
        }
        let info: URLResourceValues
        do { info = try file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .contentTypeKey]) } catch { throw PeekError.failed(L("读不到「{name}」，可能挪走了，或者没有权限", ["name": name])) }
        guard info.isRegularFile == true else { throw PeekError.failed(L("「{name}」是文件夹，给我一个文件吧", ["name": name])) }
        guard (info.fileSize ?? 0) <= SharedFile.maxBytes else { throw PeekError.failed(L("「{name}」太大了，我最多看 {limit} MB 的", ["name": name, "limit": "\(SharedFile.maxBytes / 1_000_000)"])) }
        let type = info.contentType ?? .data
        if type.conforms(to: .pdf) { return try pdf(file, name: name) }
        if type.conforms(to: .image), type != .svg {
            guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = thumbnail(source) else { throw PeekError.failed(L("「{name}」打不开，可能坏了或者尺寸太大", ["name": name])) }
            return try Peek(label: name, scope: nil, image: image)
        }
        if let kind = documents.first(where: { $0.type.map(type.conforms) ?? false })?.kind {
            guard let text = try? NSAttributedString(url: file, options: [.documentType: kind], documentAttributes: nil).string else { throw PeekError.failed(L("「{name}」打不开", ["name": name])) }
            return try written(text, name: name)
        }
        guard let text = plainText(file) else {
            throw PeekError.failed(L("「{name}」这种文件我还看不懂。图片、PDF、Word 和纯文本都可以", ["name": name]))
        }
        return try written(text, name: name)
    }

    private static func written(_ raw: String, name: String) throws -> Peek {
        let cut = SharedFile.trimmed(raw)
        guard !cut.text.isEmpty else { throw PeekError.failed(L("「{name}」里没有文字", ["name": name])) }
        return Peek(label: name, text: cut.text, note: cut.note)
    }

    // MARK: 图片

    /// 像素太多的图解开要占几个 GB，不看
    private static let maxSourcePixels = 100_000_000

    private static func thumbnail(_ source: CGImageSource) -> CGImage? {
        guard let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any], let width = info[kCGImagePropertyPixelWidth] as? Int,
              let height = info[kCGImagePropertyPixelHeight] as? Int, width > 0, height > 0, width <= maxSourcePixels / height else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: Int(PeekTarget.maxPixels),
        ] as CFDictionary).flatMap(onWhite)
    }

    /// 透明底转成 JPEG 会变黑，先垫一层白
    private static func onWhite(_ image: CGImage) -> CGImage? {
        flat(CGSize(width: image.width, height: image.height)) { $0.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height)) }
    }

    private static func flat(_ size: CGSize, _ content: (CGContext) -> Void) -> CGImage? {
        guard let context = CGContext(data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        context.setFillColor(.white)
        context.fill(CGRect(origin: .zero, size: size))
        content(context)
        return context.makeImage()
    }

    // MARK: PDF

    /// 一页页取字，够了就停；取不到字的当扫描件，看第一页的样子。
    private static func pdf(_ file: URL, name: String) throws -> Peek {
        guard let document = PDFDocument(url: file), document.pageCount > 0 else { throw PeekError.failed(L("「{name}」打不开", ["name": name])) }
        guard !document.isLocked else { throw PeekError.failed(L("「{name}」加了密码，先解锁再给我", ["name": name])) }
        var (text, pages) = ("", 0)
        while pages < document.pageCount, text.count <= SharedFile.maxCharacters {
            text += (document.page(at: pages)?.string ?? "") + "\n"
            pages += 1
        }
        let cut = SharedFile.trimmed(text)
        guard cut.text.count < minPDFText else {
            let isWhole = pages == document.pageCount && text.count <= SharedFile.maxCharacters
            return Peek(label: name, text: cut.text, note: isWhole ? joinedPhrases([L("{pages} 页", ["pages": "\(pages)"]), cut.note]) : L("共 {pages} 页，太长了，只看到第 {seen} 页", ["pages": "\(document.pageCount)", "seen": "\(pages)"]))
        }
        guard let page = document.page(at: 0) else { throw PeekError.failed(L("「{name}」打不开", ["name": name])) }
        // 手机扫描件常带旋转，画的时候会转正，画布也要跟着换宽高
        let raw = page.bounds(for: .cropBox).size
        let shown = page.rotation % 180 == 0 ? raw : CGSize(width: raw.height, height: raw.width)
        let size = PeekTarget.pixelSize(points: shown, scale: 2)
        let picture = flat(size) { context in
            context.scaleBy(x: size.width / max(1, shown.width), y: size.height / max(1, shown.height))
            page.draw(with: .cropBox, to: context)
        }
        guard let picture else { throw PeekError.failed(L("「{name}」打不开", ["name": name])) }
        return try Peek(label: name, scope: nil, image: picture, note: document.pageCount > 1 ? L("扫描件，共 {pages} 页，只看第 1 页", ["pages": "\(document.pageCount)"]) : L("扫描件"))
    }

    // MARK: 纯文本

    private static func plainText(_ file: URL) -> String? {
        guard let handle = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? handle.close() }
        // 空文件当成没有文字，而不是看不懂
        guard let data = try? handle.read(upToCount: maxTextBytes) else { return "" }
        if data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) { return String(data: data, encoding: .utf16) }
        // 有空字节的是二进制文件
        guard !data.contains(0) else { return nil }
        let chinese = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
        // 只读开头时最后一个字可能被切成两半，去掉几个字节再试
        return [.utf8, chinese].lazy.compactMap { encoding in
            (0..<4).lazy.compactMap { String(data: data.dropLast($0), encoding: encoding) }.first
        }.first
    }
}
