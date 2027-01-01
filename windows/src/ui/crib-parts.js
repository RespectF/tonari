import { LEVELS, SOURCE } from '../core/crib.js'
import { el } from './icons.js'
import { msg, t } from './i18n.js'

/** 四次选择后面再放一页出装 */
export const BUILDS = LEVELS.length
/** 一套出装分成几行：先后、名字 */
const PARTS = [['start', msg('出门')], ['boots', msg('鞋子')], ['core', msg('核心')], ['later', msg('后面补')]]
export const buildParts = (build) => PARTS.map(([key, name]) => ({ key, name: t(name), items: build[key] })).filter(({ items }) => items.length)
/** 装备图标；没拿到就用名字的头一个字占着位置 */
export const itemIcon = ({ id, name }, pictures = {}) => (pictures[id] ? el('img', { src: pictures[id], alt: '', draggable: false }) : el('span', { class: 'blank', 'aria-hidden': 'true' }, [...name][0]))
export const buildName = (index) => (index === 0 ? t('常用这套') : t('也可以这样'))

const NAMES = { prismatic: msg('棱彩'), gold: msg('黄金'), silver: msg('白银') }
/** 一条彩色胶带，写着是哪种颜色 */
export const tape = (kind) => el('span', { class: `tape ${kind}` }, t(NAMES[kind]))
export const levelName = (level) => t('{level} 级', { level })
/** 2026-12-31 → 12 月 31 日 */
export const dayName = (day) => new Intl.DateTimeFormat(document.documentElement.lang || 'zh-Hans', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
/** 条款要求处处标明来源 */
export const origin = (date) => el('span', {}, `${t('数据来自')} `, el('a', { title: SOURCE, onclick: () => window.desk.send('link:open', SOURCE) }, 'ARAMKit'), date ? ` · ${dayName(date)}` : '')
