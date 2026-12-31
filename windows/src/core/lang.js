/** 界面语言。源文字就是简体中文，别的语言按原文查表；表在 app/Assets/Languages，Mac 和 Windows 共用一份。 */
export const LANGUAGES = [['zh-Hans', '简体中文'], ['zh-Hant', '繁體中文'], ['en', 'English'], ['ja', '日本語']]
export const LANGUAGE_IDS = LANGUAGES.map(([id]) => id)

let current = { id: 'zh-Hans', table: {} }

export const language = () => current.id
/** 正在用的语言和文字表，交给页面 */
export const wording = () => current
export function setLanguage(id, table = {}) { current = { id, table } }

/** 换成当前语言；没翻到的用原文。`{名字}` 是要填进去的内容，只扫一遍，填进去的内容里带花括号也不会再替换 */
export const t = (source, values = {}) => (current.table[source] ?? source).replace(/\{(\w+)\}/g, (raw, name) => (name in values ? String(values[name]) : raw))

/** 写在常量里、用的时候才翻的文字，先这样标出来，测试靠它找齐要翻译的原文 */
export const msg = (source) => source

/** 几个短语连成一句 */
export const joined = (parts) => parts.join(t('，'))

const spokenBy = (tag) => {
  const lower = String(tag).toLowerCase()
  // 写明了简繁就听它的，没写再看地区
  if (/^zh\b/.test(lower)) return !lower.includes('hans') && /hant|-(tw|hk|mo)\b/.test(lower) ? 'zh-Hant' : 'zh-Hans'
  return ['en', 'ja'].find((id) => lower === id || lower.startsWith(`${id}-`)) ?? null
}

/** `auto` 跟随系统：按系统的语言顺序找第一个会说的，都不会就用英语 */
export const pickLanguage = (choice, preferred = []) => (LANGUAGE_IDS.includes(choice) ? choice : preferred.map(spokenBy).find(Boolean) ?? 'en')

const NAMES = { 'zh-Hant': '繁体中文（台湾用语）', en: '英语', ja: '日语' }
const MANNER = {
  'zh-Hant': '', en: '，像母语者平时发消息那样自然，通常一两句，不超过 40 个词', ja: '，像熟人之间发 LINE 那样自然，通常一两句，不超过 80 个字',
}
const NOTE_STYLE = { 'zh-Hant': '主语仍用“对方”，例如“對方不吃香菜”', en: '不写主语，例如 Doesn\'t eat cilantro', ja: '不写主语，例如 パクチーが苦手' }

/** 下面几条加在给模型的话最后，简体中文不用加 */
export const speakRule = (id = current.id) => (NAMES[id] ? `用${NAMES[id]}说话${MANNER[id]}；对方换了语言就跟着换。用工具记事、定提醒、写笔记时，里面的话也用${NAMES[id]}。` : null)
export const diaryRule = (id = current.id) => (NAMES[id] ? `日记用${NAMES[id]}写${id === 'en' ? '，80 到 160 个词' : ''}。` : null)
export const memoryRule = (id = current.id) => (NAMES[id] ? `每条记忆用${NAMES[id]}写，${NOTE_STYLE[id]}。` : null)
export const lineRule = (id = current.id) => (NAMES[id] ? `这句话用${NAMES[id]}写。` : null)

/** 英文、日文同样的意思要更多字母，限制跟着放宽 */
export const roomy = (limit, id = current.id) => (id === 'en' ? Math.round(limit * 2.5) : id === 'ja' ? Math.round(limit * 1.5) : limit)
