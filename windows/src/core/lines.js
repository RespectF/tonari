import { t } from './lang.js'

/** 主动冒泡时说的话，写死在本地；角色有自己的版本就用自己的。 */
export const COMMON = {
  greeting: ['你好，我是{name}。点我聊天，拖我换位置'],
  finished: ['「{project}」跑完啦，用了{duration}', '搞定！「{project}」等你验收，{duration}', '「{project}」收工，{duration}，去看看？'],
  needsYou: ['「{project}」停下来了，等你点个头', '这边这边，「{project}」有事问你'],
  break: ['坐了 {minutes} 分钟了，来，喝口水', '{minutes} 分钟没起身了，站起来走两步吧', '眼睛歇会儿，看看远处，都 {minutes} 分钟啦'],
  late: ['这个点了还不睡？', '过零点了，剩下的明天再说吧'],
  sulk: ['头还在转……不理你了，摸头也没用！（大概）', '你当我是雪花球吗！哼，不好好摸摸头别想和好'],
  stillAngry: ['哼，摸一下就想和好？', '……手拿开。算了，再摸一下看看', '我还没消气呢'],
  softening: ['……也、也不是那么生气了', '再摸一下，就一下', '看在你有诚意的份上……'],
  forgiven: ['好吧，原谅你了。下次轻点！', '哼，这次就算了……不许告诉别人我这么好哄'],
  diaryToday: ['今天的日记写好了，想看就点我', '写完日记啦。点我可以看，不许笑'],
  diaryLate: ['昨天的日记补上了，点我看', '趁你不在把日记补完了，要看吗？'],
  'fest.newYear': ['新年快乐！新的一年也请多关照'],
  'fest.newYearsEve': ['除夕啦，今晚好好吃饭，好好守岁'],
  'fest.springFestival': ['过年好！新春快乐，万事顺意'],
  'fest.lantern': ['元宵节快乐，今天记得吃碗汤圆'],
  'fest.qingming': ['今天清明，天气好的话出去走走吧'],
  'fest.labor': ['劳动节快乐！今天就别劳动了吧'],
  'fest.dragonBoat': ['端午安康！你吃甜粽还是咸粽？'],
  'fest.qixi': ['七夕了，抬头看看星星吧'],
  'fest.midAutumn': ['中秋快乐！月亮替你看过了，很圆'],
  'fest.nationalDay': ['国庆快乐！难得的长假，好好歇歇'],
  'fest.christmas': ['圣诞快乐！给你下了一场雪'],
}

/** 短任务你多半正盯着，只摆个高兴的样子，不弹气泡 */
export const ANNOUNCE_AFTER_SECONDS = 30

export function pickLine(own, key, values, seed) {
  const options = own?.[key]?.length ? own[key] : (COMMON[key] ?? []).map((line) => t(line))
  if (!options.length) return ''
  // 一次扫完占位符，项目名里就算带花括号也不会被再替换一遍
  return options[Math.abs(seed) % options.length].replace(/\{([a-z]+)\}/g, (raw, name) => (name in values ? String(values[name]) : raw))
}

export function duration(seconds) {
  const total = Math.max(1, Math.round(seconds))
  if (total < 60) return t('{count} 秒', { count: total })
  if (total < 3600) return t('{count} 分钟', { count: Math.floor(total / 60) })
  const minutes = Math.floor((total % 3600) / 60)
  const hours = Math.floor(total / 3600)
  return minutes ? t('{hours} 小时 {minutes} 分', { hours, minutes }) : t('{count} 小时', { count: hours })
}

/** 话长就多留一会儿，读得完 */
export const readingMs = (text, atLeast = 10) => Math.max(atLeast, Math.min(60, 4 + text.length * 0.25)) * 1000
