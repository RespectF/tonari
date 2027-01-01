import { clockLabel, dateKey, dayLabel, weekdayOf, weekdays } from '../days.js'
import { t } from '../words.js'

/** 往前、往后最多找这么多天 */
const REACH = 366
/** 过了点这么久才轮到，算晚了 */
const LATE_MS = 120_000
const WORKDAYS = '1,2,3,4,5'

const at = (day, time) => { const [hour, minute] = time.split(':').map(Number); return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime() }
const plus = (day, count) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + count)
const lastOf = (day) => new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate()

const FITS = {
  daily: () => true,
  weekly: (when, day) => when.days.includes(weekdayOf(day)),
  // 没有 31 号的月份，放在最后一天
  monthly: (when, day) => day.getDate() === Math.min(when.date, lastOf(day)),
  once: (when, day) => when.day === dateKey(day),
}
const fits = (when, day) => FITS[when.repeat](when, day)

/** 之后最近的一次；没有了是 null */
export function nextAfter(when, now) {
  for (let count = 0, day = new Date(now); count <= REACH; count += 1, day = plus(day, 1)) if (fits(when, day) && at(day, when.time) > now) return at(day, when.time)
  return null
}

function lastBefore(when, now, since) {
  for (let count = 0, day = new Date(now); count <= REACH; count += 1, day = plus(day, -1)) {
    const time = at(day, when.time)
    if (time <= since) return null
    if (fits(when, day) && time <= now) return time
  }
  return null
}

/** 上次看到 `since`，现在该办哪次：`{ run, isLate }`；错过的已经隔天了，就不补，返回 `{ skipped }`；没有是 null */
export function due(when, since, now) {
  const time = lastBefore(when, now, since)
  if (time === null) return null
  return new Date(time).toDateString() === new Date(now).toDateString() ? { run: time, isLate: now - time > LATE_MS } : { skipped: time }
}

function tidyTime(raw) {
  const [, hour, minute] = /^([01]?\d|2[0-3])[:：]([0-5]\d)$/.exec(String(raw ?? '').trim()) ?? []
  if (hour === undefined) throw new Error(t('几点没写对，要写成 09:00 这样'))
  return `${hour.padStart(2, '0')}:${minute}`
}

const TIDY = {
  daily: () => ({}),
  weekly: ({ days }) => {
    const list = [...new Set((Array.isArray(days) ? days : []).map(Number))].filter((day) => Number.isInteger(day) && day >= 1 && day <= 7).sort()
    if (!list.length) throw new Error(t('还没选周几'))
    return { days: list }
  },
  monthly: ({ date }) => {
    if (!Number.isInteger(Number(date)) || Number(date) < 1 || Number(date) > 31) throw new Error(t('几号要在 1 到 31 之间'))
    return { date: Number(date) }
  },
  once: ({ day }) => {
    const [, year, month, date] = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(day ?? '').trim()) ?? []
    const real = new Date(Number(year), Number(month) - 1, Number(date))
    if (year === undefined || real.getMonth() !== Number(month) - 1) throw new Error(t('日期没写对，要写成 2027-01-08 这样'))
    return { day: dateKey(real) }
  },
}

/** 收拾好再存：不认得的字段去掉，写错的抛错说清楚 */
export function tidyWhen(raw) {
  const repeat = raw?.repeat
  if (!Object.hasOwn(TIDY, repeat ?? '')) throw new Error(t('还没选多久一次'))
  return { repeat, ...TIDY[repeat](raw), time: tidyTime(raw.time) }
}

/** `周一到周五 09:00` */
export function spokenWhen({ repeat, days, date, day, time }) {
  if (repeat === 'daily' || days?.length === 7) return t('每天 {time}', { time })
  if (repeat === 'monthly') return t('每月 {date} 号 {time}', { date, time })
  if (repeat === 'once') return t('{day} {time}，只一次', { day: dayLabel(new Date(`${day}T12:00:00`)), time })
  if (String(days) === WORKDAYS) return t('周一到周五 {time}', { time })
  return String(days) === '6,7' ? t('周六和周日 {time}', { time }) : t('每{days} {time}', { days: weekdays(days), time })
}

/** 改的时候边改边看的：怎么说、下次是哪天。改到一半还不对的，说哪里不对 */
export function timing(raw, now) {
  try {
    const when = tidyWhen(raw)
    const next = nextAfter(when, now)
    return { isRight: next !== null, timing: spokenWhen(when), next: next === null ? tooFar(when, now) : t('下次 {day}', { day: dayLabel(next) }) }
  } catch (error) { return { isRight: false, timing: '', next: error.message } }
}

/** 没有下一次的，是过了还是太远 */
export const tooFar = ({ day, time }, now) => (new Date(`${day}T${time}:00`).getTime() <= now ? t('这个时间已经过了') : t('只能定一年以内的'))
export const momentText = (at) => `${dayLabel(at)} ${clockLabel(at)}`
