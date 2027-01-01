import { tongue } from './words.js'

/** 周一到周日。英文、日文按各自的习惯，和两端界面上的写法一致 */
const WEEKDAYS = { 'zh-Hans': [...'一二三四五六日'].map((name) => `周${name}`), 'zh-Hant': [...'一二三四五六日'].map((name) => `週${name}`), en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ja: [...'月火水木金土日'] }
const COMMAS = { en: ', ', ja: '・' }
const LOCALES = { en: 'en-US', ja: 'ja-JP' }
const mine = (table) => table[tongue()] ?? table['zh-Hans']

export const two = (value) => String(value).padStart(2, '0')
/** 1 是周一，7 是周日 */
export const weekdayOf = (day) => day.getDay() || 7
export const weekdays = (days) => days.map((day) => mine(WEEKDAYS)[day - 1]).join(COMMAS[tongue()] ?? '、')
/** `2027-01-08` */
export const dateKey = (day) => `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`
/** `09:00` */
export const clockLabel = (at) => { const day = new Date(at); return `${two(day.getHours())}:${two(day.getMinutes())}` }

/** `1 月 8 日 周五` */
export function dayLabel(at) {
  const day = new Date(at)
  const locale = LOCALES[tongue()]
  if (locale) return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', weekday: 'short' }).format(day)
  return `${day.getMonth() + 1} 月 ${day.getDate()} 日 ${weekdays([weekdayOf(day)])}`
}
