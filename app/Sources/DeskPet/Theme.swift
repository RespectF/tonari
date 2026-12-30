import AppKit
import SwiftUI

/// 界面配色从角色主色推出来；固定浅色，桌面深浅都看得清。
@MainActor
enum Theme {
    private(set) static var accentColor = nsColor(0xD97757)

    static var accent: Color { Color(nsColor: accentColor) }
    /// 压深的主色：写小字、做主按钮，白底上看得清
    static var deep: Color { shade(0.30) }
    static var paperTop: Color { tint(0.975) }
    static var paper: Color { tint(0.95) }
    static var paperBottom: Color { tint(0.89) }
    static var wash: Color { tint(0.72) }
    static var mine: Color { tint(0.70) }
    static var line: Color { tint(0.76) }
    /// 浮在纸上的白卡片
    static let raised = Color(nsColor: nsColor(0xFFFEFC))
    static let ink = Color(nsColor: nsColor(0x3A2A22))
    static let faint = ink.opacity(0.68)
    static let hairline = ink.opacity(0.10)
    static let danger = Color(nsColor: nsColor(0xA8322A))

    static var primary: LinearGradient { LinearGradient(colors: [shade(0.14), shade(0.28)], startPoint: .top, endPoint: .bottom) }
    static var mineFill: LinearGradient { LinearGradient(colors: [tint(0.76), tint(0.66)], startPoint: .top, endPoint: .bottom) }

    static let heartColor = nsColor(0xE8576B)
    static let sleepColor = nsColor(0x7C8FB8)
    static let sparkColor = nsColor(0xF2B33D)

    /// 气泡窗口四周留给阴影的空白
    static let shadowMargin: CGFloat = 20

    static func use(_ accent: String) { accentColor = color(accent) ?? nsColor(0xD97757) }

    static func font(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight, design: .rounded) }

    /// 形如 `#D97757`；写错了返回 nil
    static func color(_ hex: String) -> NSColor? {
        guard hex.wholeMatch(of: /#[0-9A-Fa-f]{6}/) != nil, let value = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return nsColor(value)
    }

    private static func tint(_ white: CGFloat) -> Color { Color(nsColor: accentColor.blended(withFraction: white, of: nsColor(0xFFFDFA)) ?? accentColor) }
    private static func shade(_ dark: CGFloat) -> Color { Color(nsColor: accentColor.blended(withFraction: dark, of: nsColor(0x2A1610)) ?? accentColor) }

    private static func nsColor(_ hex: UInt32) -> NSColor {
        NSColor(srgbRed: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }

    /// 纸的细颗粒：一小块固定的杂点，平铺开；凑近才看得见
    fileprivate static let grain: Image? = {
        let side = 128
        var seed: UInt32 = 20_270_101
        let pixels = (0..<side * side).flatMap { _ -> [UInt8] in
            seed = seed &* 1_664_525 &+ 1_013_904_223
            let alpha = UInt8((seed >> 24) % 15)
            // 预乘过的深棕色
            return [alpha / 4, alpha / 6, alpha / 8, alpha]
        }
        guard let data = CGDataProvider(data: Data(pixels) as CFData),
              let image = CGImage(width: side, height: side, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: side * 4, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return nil }
        return Image(decorative: image, scale: 2)
    }()
}

/// 带一点明暗和颗粒的纸面
struct Paper: View {
    var body: some View {
        LinearGradient(colors: [Theme.paperTop, Theme.paper, Theme.paperBottom], startPoint: .top, endPoint: .bottom)
            .overlay { Theme.grain?.resizable(resizingMode: .tile) }
            .accessibilityHidden(true)
    }
}

extension View {
    /// 一张浮在桌面上的纸：上沿有高光，贴身一层硬影，远处一层软影。
    func floatingPaper(_ shape: some Shape) -> some View {
        background { Paper() }
            .clipShape(shape)
            .overlay {
                shape.stroke(LinearGradient(colors: [.white, .white.opacity(0.2)], startPoint: .top, endPoint: .bottom), lineWidth: 2).clipShape(shape)
            }
            .overlay { shape.stroke(Theme.ink.opacity(0.14), lineWidth: 0.75) }
            .shadow(color: Theme.ink.opacity(0.16), radius: 1.5, y: 1)
            .shadow(color: Theme.ink.opacity(0.20), radius: 11, y: 6)
            .padding(Theme.shadowMargin)
    }

    /// 纸上的白卡片，微微抬起来
    /// 圆角接近高度一半的（输入框）要用 `.circular`，不然两侧会多出一小截竖线
    func raisedCard(_ radius: CGFloat = 14, style: RoundedCornerStyle = .continuous, stroke: Color = Theme.hairline) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: style)
        return background(shape.fill(Theme.raised).shadow(color: Theme.ink.opacity(0.09), radius: 3, y: 1.5))
            .overlay(shape.strokeBorder(stroke, lineWidth: 0.75))
    }

    /// 压进纸里的凹槽，放只读内容
    func sunken(_ radius: CGFloat = 10) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .circular)
        return background(shape.fill(Theme.ink.opacity(0.045)))
            .overlay(shape.strokeBorder(Theme.ink.opacity(0.07), lineWidth: 0.75))
    }
}
