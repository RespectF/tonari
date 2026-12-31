import Foundation

/// 主动冒泡时说的话，写死在本地；角色有自己的版本就用自己的，没有就用这里通用的。
public struct PetLines: Equatable, Sendable {
    /// 短任务你多半正盯着，只摆个高兴的样子，不弹气泡。
    public static let announceAfterSeconds: Double = 30
    static let namesAppAfterMinutes = 30
    /// 一个英文字母比一个汉字读得快得多
    private static var secondsPerCharacter: Double { Language.current == .en ? 0.1 : 0.25 }
    private static let longestBubble: Double = 60

    /// 话长就多留一会儿，读得完
    public static func readingSeconds(_ text: String, atLeast shortest: Double = 10) -> Double {
        max(shortest, min(longestBubble, 4 + Double(text.count) * secondsPerCharacter))
    }

    /// 每次现查翻译，换了语言马上跟着变
    static var common: [String: [String]] { [
        "greeting": [L("你好，我是{name}。点我聊天，拖我换位置")],
        "finished": [L("「{project}」跑完啦，用了{duration}"), L("搞定！「{project}」等你验收，{duration}"), L("「{project}」收工，{duration}，去看看？")],
        "needsYou": [L("「{project}」停下来了，等你点个头"), L("这边这边，「{project}」有事问你")],
        "break": [L("坐了 {minutes} 分钟了，来，喝口水"), L("{minutes} 分钟没起身了，站起来走两步吧"), L("眼睛歇会儿，看看远处，都 {minutes} 分钟啦")],
        "breakFocus": [L("在「{app}」里待了 {minutes} 分钟了，来，喝口水"), L("「{app}」看了 {minutes} 分钟啦，起来走两步吧")],
        "late": [L("这个点了还不睡？"), L("过零点了，剩下的明天再说吧")],
        "sulk": [L("头还在转……不理你了，摸头也没用！（大概）"), L("你当我是雪花球吗！哼，不好好摸摸头别想和好")],
        "stillAngry": [L("哼，摸一下就想和好？"), L("……手拿开。算了，再摸一下看看"), L("我还没消气呢")],
        "softening": [L("……也、也不是那么生气了"), L("再摸一下，就一下"), L("看在你有诚意的份上……")],
        "forgiven": [L("好吧，原谅你了。下次轻点！"), L("哼，这次就算了……不许告诉别人我这么好哄")],
        "diaryToday": [L("今天的日记写好了，想看就点我"), L("写完日记啦。点我可以看，不许笑")],
        "diaryLate": [L("昨天的日记补上了，点我看"), L("趁你不在把日记补完了，要看吗？")],
    ] }

    /// 每个节日一句，键是 `fest.` 加节日名
    static var festivals: [String: [String]] { [
        "fest.newYear": [L("新年快乐！新的一年也请多关照")],
        "fest.newYearsEve": [L("除夕啦，今晚好好吃饭，好好守岁")],
        "fest.springFestival": [L("过年好！新春快乐，万事顺意")],
        "fest.lantern": [L("元宵节快乐，今天记得吃碗汤圆")],
        "fest.qingming": [L("今天清明，天气好的话出去走走吧")],
        "fest.labor": [L("劳动节快乐！今天就别劳动了吧")],
        "fest.dragonBoat": [L("端午安康！你吃甜粽还是咸粽？")],
        "fest.qixi": [L("七夕了，抬头看看星星吧")],
        "fest.midAutumn": [L("中秋快乐！月亮替你看过了，很圆")],
        "fest.nationalDay": [L("国庆快乐！难得的长假，好好歇歇")],
        "fest.christmas": [L("圣诞快乐！给你下了一场雪")],
    ] }
    /// 角色文件里能写的全部台词
    static let keys = Set(common.keys).union(festivals.keys)

    private let own: [String: [String]]

    public init(own: [String: [String]] = [:]) { self.own = own }

    public func greeting(name: String) -> String { pick("greeting", ["name": name], 0) }

    public func text(for event: WorkEvent, seed: Int) -> String {
        switch event {
        case let .finished(project, seconds, _): pick("finished", ["project": project, "duration": Self.duration(seconds)], seed)
        case let .needsYou(project, _): pick("needsYou", ["project": project], seed)
        }
    }

    /// `focus` 是一直在用的 App 和分钟数；待得够久才点名。
    public func text(for reminder: Reminder, focus: (app: String, minutes: Int)? = nil, seed: Int) -> String {
        switch reminder {
        case let .takeBreak(minutes):
            if let focus, focus.minutes >= Self.namesAppAfterMinutes {
                return pick("breakFocus", ["app": focus.app, "minutes": "\(focus.minutes)"], seed)
            }
            return pick("break", ["minutes": "\(minutes)"], seed)
        case .lateNight: return pick("late", [:], seed)
        }
    }

    /// 晃完她开始生气，顺便告诉你怎么哄
    public func sulk(seed: Int) -> String { pick("sulk", [:], seed) }

    public func text(for reaction: Temper.Reaction, seed: Int) -> String {
        switch reaction {
        case .stillAngry: pick("stillAngry", [:], seed)
        case .softening: pick("softening", [:], seed)
        case .forgiven: pick("forgiven", [:], seed)
        }
    }

    public func festival(_ festival: Festival, seed: Int) -> String { pick("fest.\(festival.rawValue)", [:], seed) }

    public func diary(isToday: Bool, seed: Int) -> String { pick(isToday ? "diaryToday" : "diaryLate", [:], seed) }

    static func duration(_ seconds: Double) -> String { LocalDate.duration(seconds: max(1, Int(seconds.rounded()))) }

    /// 一次扫完占位符，项目名里就算带花括号也不会被再替换一遍。
    private func pick(_ key: String, _ values: [String: String], _ seed: Int) -> String {
        let options = own[key].flatMap { $0.isEmpty ? nil : $0 } ?? Self.common[key] ?? Self.festivals[key] ?? []
        guard !options.isEmpty else { return "" }
        return Translator.filling(options[Int(seed.magnitude % UInt(options.count))], values)
    }
}
