import { lunarDay } from './lunar.js'

export const FESTIVALS = {
  newYear: { name: '元旦', fireworks: true },
  newYearsEve: { name: '除夕', fireworks: true, rising: ['🏮'], density: 2 },
  springFestival: { name: '春节', fireworks: true, falling: ['🧧', '🏮'], density: 3 },
  lantern: { name: '元宵节', rising: ['🏮'], density: 4 },
  qingming: { name: '清明', falling: ['🍃'], density: 1.5 },
  labor: { name: '劳动节', falling: ['🌼', '🌿', '🌷'] },
  dragonBoat: { name: '端午节', falling: ['🍃', '🐲', '🌿'], density: 4 },
  qixi: { name: '七夕', falling: ['⭐', '✨', '🎋'] },
  midAutumn: { name: '中秋节', falling: ['🌼', '🥮', '🐇'], density: 4 },
  nationalDay: { name: '国庆节', fireworks: true },
  christmas: { name: '圣诞节', falling: ['❄️', '❄️', '🎄', '🔔'], density: 6 },
}

const LUNAR = { eve: 'newYearsEve', '1-1': 'springFestival', '1-15': 'lantern', '5-5': 'dragonBoat', '7-7': 'qixi', '8-15': 'midAutumn' }
const SOLAR = { '1-1': 'newYear', '5-1': 'labor', '10-1': 'nationalDay', '12-25': 'christmas' }
/** 节气近似公式，2000 到 2099 年适用 */
const qingmingDay = (year) => Math.floor((year % 100) * 0.2422 + 4.81) - Math.floor((year % 100) / 4)

/** 这一天是什么节；农历节日优先 */
export function festivalOn(date) {
  const lunar = LUNAR[lunarDay(date)]
  if (lunar) return lunar
  if (date.getMonth() === 3 && date.getDate() === qingmingDay(date.getFullYear())) return 'qingming'
  return SOLAR[`${date.getMonth() + 1}-${date.getDate()}`] ?? null
}

/** 清明是祭扫的日子，不欢呼 */
export const isCheerful = (festival) => festival !== 'qingming'
export const greetedMark = (festival, date) => `${date.getFullYear()}.${festival}`

/** 一个节只送一次；元旦和春节零点你还在，就在零点送，其他时候等 8 点到 23 点 */
export function dueFestival(now, greeted) {
  const festival = festivalOn(now)
  if (!festival || greetedMark(festival, now) === greeted) return null
  const isMidnight = ['newYear', 'springFestival'].includes(festival) && now.getHours() === 0 && now.getMinutes() < 10
  return isMidnight || (now.getHours() >= 8 && now.getHours() < 23) ? festival : null
}
