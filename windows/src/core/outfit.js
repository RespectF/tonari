import { msg } from './lang.js'
import { lunarDay } from './lunar.js'

export const OUTFITS = {
  spring: msg('春装'), summer: msg('夏装'), autumn: msg('秋装'), winter: msg('冬装'), night: msg('居家睡衣'),
  'new-year': msg('跨年礼服'), 'spring-festival': msg('新春装'), hanfu: msg('汉服'), christmas: msg('圣诞装'),
}

const SPRING_DAYS = ['eve', '1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-15']
const HANFU_DAYS = ['5-5', '7-7', '8-15']

function festive(now) {
  const day = `${now.getMonth() + 1}-${now.getDate()}`
  if (day === '12-24' || day === '12-25') return 'christmas'
  if (day === '12-31' || day === '1-1') return 'new-year'
  const lunar = lunarDay(now)
  if (SPRING_DAYS.includes(lunar)) return 'spring-festival'
  return HANFU_DAYS.includes(lunar) ? 'hanfu' : null
}

/** 过节穿节日那套，夜里换睡衣，白天跟着季节走 */
export function suitedOutfit(now) {
  const special = festive(now)
  if (special) return special
  if (now.getHours() >= 22 || now.getHours() < 8) return 'night'
  const month = now.getMonth() + 1
  if (month >= 3 && month <= 5) return 'spring'
  if (month >= 6 && month <= 8) return 'summer'
  return month >= 9 && month <= 11 ? 'autumn' : 'winter'
}

/** `choice`：`auto` 跟着变，`usual` 平时那身，或者某一套的名字；返回 null 表示平时那身 */
export function chosenOutfit(choice, now) {
  if (choice === 'usual') return null
  return choice in OUTFITS ? choice : suitedOutfit(now)
}
