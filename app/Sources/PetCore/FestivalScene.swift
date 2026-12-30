import Foundation

/// 节日特效每一刻长什么样。只由时间和种子决定，画面交给界面层。
/// 坐标：宽高都是 0 到 1，左下角是原点。
public struct FestivalScene: Sendable {
    /// 飘着的小东西
    public struct Flake: Equatable, Sendable {
        public let symbol: String
        public let x, y, angle, size, alpha: Double
    }

    /// 火箭和火星拖出来的一小段亮线
    public struct Streak: Equatable, Sendable {
        public let from, to: (x: Double, y: Double)
        /// 0 到 1，画的人自己换成颜色
        public let hue: Double
        public let width, alpha: Double

        public static func == (a: Streak, b: Streak) -> Bool { a.from == b.from && a.to == b.to && a.hue == b.hue && a.width == b.width && a.alpha == b.alpha }
    }

    private struct Drop: Sendable {
        let symbol: String
        let x, start, speed, sway, phase, spin, size: Double
        let isRising: Bool
        var end: Double { start + 1.1 / speed }
    }

    private struct Rocket: Sendable {
        let x, drift, top, start, hue: Double
        let sparks: [(angle: Double, speed: Double, life: Double, tint: Double)]
        var burst: Double { start + FestivalScene.climb }
    }

    /// 只在开头这么久里放出新的，之后等它们落完
    static let emitting = 6.0
    private static let climb = 0.95
    private static let sparkLife = 1.5
    private static let sparks = 96
    private static let hues = [0.0, 0.07, 0.13, 0.55, 0.85, 0.95]

    private let drops: [Drop]
    private let rockets: [Rocket]
    public let duration: Double

    public init(_ show: Festival.Show, seed: UInt64) {
        var dice = Dice(state: seed)
        func scatter(_ symbols: [String], isRising: Bool) -> [Drop] {
            guard !symbols.isEmpty else { return [] }
            return (0..<Int(show.density * Self.emitting)).map { index in
                Drop(symbol: symbols[index % symbols.count], x: dice.roll(0.04, 0.96), start: Double(index) / show.density + dice.roll(0, 0.4),
                     speed: isRising ? dice.roll(0.17, 0.24) : dice.roll(0.18, 0.3), sway: dice.roll(0.01, 0.035), phase: dice.roll(0, 6.28),
                     spin: isRising ? 0 : dice.roll(-1.3, 1.3), size: dice.roll(0.045, 0.078), isRising: isRising)
            }
        }
        drops = scatter(show.falling, isRising: false) + scatter(show.rising, isRising: true)
        rockets = !show.fireworks ? [] : (0..<9).map { index in
            let hue = Self.hues[index % Self.hues.count]
            let sparks = (0..<Self.sparks).map { spark in
                (angle: Double(spark) / Double(Self.sparks) * 2 * .pi + dice.roll(-0.04, 0.04), speed: dice.roll(0.1, 0.42), life: dice.roll(0.9, Self.sparkLife), tint: dice.roll(-0.03, 0.03))
            }
            return Rocket(x: dice.roll(0.36, 0.64), drift: dice.roll(-0.05, 0.05), top: dice.roll(0.5, 0.68), start: Double(index) * Self.emitting / 9, hue: hue, sparks: sparks)
        }
        duration = max(drops.map(\.end).max() ?? 0, rockets.map { $0.burst + Self.sparkLife }.max() ?? 0)
    }

    public func flakes(at time: Double) -> [Flake] {
        drops.compactMap { drop in
            guard time >= drop.start, time <= drop.end else { return nil }
            let age = time - drop.start
            let travelled = age * drop.speed - 0.05
            let y = drop.isRising ? travelled : 1 - travelled
            return Flake(symbol: drop.symbol, x: drop.x + sin(age * 1.3 + drop.phase) * drop.sway, y: y, angle: drop.spin * age, size: drop.size, alpha: Self.edgeFade(y))
        }
    }

    public func streaks(at time: Double) -> [Streak] { rockets.flatMap { Self.streaks($0, at: time) } }

    private static func streaks(_ rocket: Rocket, at time: Double) -> [Streak] {
        guard time >= rocket.start else { return [] }
        if time < rocket.burst {
            func position(_ age: Double) -> (x: Double, y: Double) {
                let part = max(0, min(1, age / climb))
                return (rocket.x + rocket.drift * part, 0.05 + (rocket.top - 0.05) * (1 - (1 - part) * (1 - part)))
            }
            let age = time - rocket.start
            return [Streak(from: position(age - 0.12), to: position(age), hue: 0.12, width: 0.005, alpha: 0.9)]
        }
        let age = time - rocket.burst
        return rocket.sparks.compactMap { spark in
            guard age < spark.life else { return nil }
            /// 冲出去越来越慢，再被重力拉下来
            func position(_ age: Double) -> (x: Double, y: Double) {
                let reach = spark.speed * (1 - exp(-2.4 * max(0, age))) / 2.4 * 2
                return (rocket.x + rocket.drift + cos(spark.angle) * reach, rocket.top + sin(spark.angle) * reach - 0.07 * age * age)
            }
            let left = 1 - age / spark.life
            let hue = (rocket.hue + spark.tint + 1).truncatingRemainder(dividingBy: 1)
            return Streak(from: position(age - 0.09), to: position(age), hue: hue, width: 0.0022 + 0.0035 * left, alpha: min(1, left * 1.6))
        }
    }

    /// 上下边缘淡出，免得在窗口边上被一刀切掉
    private static func edgeFade(_ y: Double) -> Double { max(0, min(1, min(y / 0.1, (1 - y) / 0.08))) }

    /// 同一个种子每次都一样的随机数（SplitMix64）
    private struct Dice {
        var state: UInt64

        mutating func roll(_ low: Double, _ high: Double) -> Double {
            state &+= 0x9E37_79B9_7F4A_7C15
            var mixed = state
            mixed = (mixed ^ (mixed >> 30)) &* 0xBF58_476D_1CE4_E5B9
            mixed = (mixed ^ (mixed >> 27)) &* 0x94D0_49BB_1331_11EB
            return low + (high - low) * Double((mixed ^ (mixed >> 31)) >> 11) / Double(1 << 53)
        }
    }
}
