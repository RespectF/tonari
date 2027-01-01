import { language } from './lang.js'

const WEEKDAYS = { 'zh-Hans': ['周', '日一二三四五六'], 'zh-Hant': ['週', '日一二三四五六'] }
const LOCALES = { en: 'en-US', ja: 'ja-JP' }
const two = (value) => String(value).padStart(2, '0')

const DAYS = { en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ja: [...'月火水木金土日'] }
/** 从周一到周日，小圆钮上写的 */
export const weekdayNames = () => DAYS[language()] ?? [...'一二三四五六日']

/** `12 月 30 日`；`hasWeekday` 时是 `12 月 30 日 周三`。英语、日语按各自的习惯写 */
export function dayLabel(date, { hasWeekday = false } = {}) {
  const locale = LOCALES[language()]
  if (locale) return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(hasWeekday ? { weekday: 'short' } : {}) }).format(date)
  const [prefix, names] = WEEKDAYS[language()]
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日${hasWeekday ? ` ${prefix}${names[date.getDay()]}` : ''}`
}

/** 今天的只写几点几分，别的日子带上日期 */
export function momentLabel(at, now = Date.now()) {
  const date = new Date(at)
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`
  return date.toDateString() === new Date(now).toDateString() ? clock : `${dayLabel(date)} ${clock}`
}

export function diaryTitle(day) {
  const date = new Date(`${day}T12:00:00`)
  return Number.isNaN(date.getTime()) ? day : dayLabel(date, { hasWeekday: true })
}
