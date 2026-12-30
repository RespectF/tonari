import CoreGraphics

public enum PeekScope: Sendable {
    case window, screen
}

/// 系统窗口列表里的一项，按从前到后排列。
public struct ScreenWindow: Equatable, Sendable {
    public let id: UInt32
    public let ownerPID: Int32
    public let layer: Int
    public let frame: CGRect

    public init(id: UInt32, ownerPID: Int32, layer: Int, frame: CGRect) {
        self.id = id
        self.ownerPID = ownerPID
        self.layer = layer
        self.frame = frame
    }
}

public enum PeekTarget {
    /// 截图长边上限（像素），再大模型也会缩小，只会白传
    public static let maxPixels: CGFloat = 2000
    private static let minimumSide: CGFloat = 100

    /// 这个 App 最前面的普通窗口；菜单、浮层和零碎小窗不算。
    public static func frontWindow(of pid: Int32, in windows: [ScreenWindow]) -> ScreenWindow? {
        windows.first { $0.ownerPID == pid && $0.layer == 0 && min($0.frame.width, $0.frame.height) >= minimumSide }
    }

    public static func pixelSize(points: CGSize, scale: CGFloat) -> CGSize {
        let full = CGSize(width: points.width * scale, height: points.height * scale)
        let ratio = min(1, maxPixels / max(full.width, full.height, 1))
        return CGSize(width: max(1, (full.width * ratio).rounded()), height: max(1, (full.height * ratio).rounded()))
    }
}
