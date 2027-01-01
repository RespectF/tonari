import { SOURCE } from '../core/crib.js'
import { el } from './icons.js'
import { msg, t } from './i18n.js'

const NAMES = { prismatic: msg('棱彩'), gold: msg('黄金'), silver: msg('白银') }
/** 一条彩色胶带，写着是哪种颜色 */
export const tape = (kind) => el('span', { class: `tape ${kind}` }, t(NAMES[kind]))
export const levelName = (level) => t('{level} 级', { level })
/** 2026-12-31 → 12 月 31 日 */
export const dayName = (day) => new Intl.DateTimeFormat(document.documentElement.lang || 'zh-Hans', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
/** 条款要求处处标明来源 */
export const origin = (date) => el('span', {}, `${t('数据来自')} `, el('a', { title: SOURCE, onclick: () => window.desk.send('link:open', SOURCE) }, 'ARAMKit'), date ? ` · ${dayName(date)}` : '')
