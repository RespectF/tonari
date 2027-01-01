import { PROVIDERS } from '../../../core/src/brain/api.js'
import { cleanProfile } from './profile.js'
import { OUTFITS } from './outfit.js'
import { LANGUAGE_IDS, msg } from './lang.js'

export const SIZES = [[msg('小'), 180], [msg('中'), 240], [msg('大'), 320]]
export const CHARACTER_IDS = ['claude', 'chatgpt', 'deepseek']
/** 编号会拼进路径，只认这些字符。自己加的形象编号是 `my-` 开头 */
export const isCharacterID = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id)

/** 只有开和关的设置 */
export const SWITCHES = ['quiet', 'memory', 'diary', 'festivals', 'tools', 'tasks', 'care', 'autoHide', 'openAtLogin', 'autoUpdate', 'crib', 'follow', 'hush']

export const DEFAULTS = Object.freeze({
  character: 'claude', language: 'auto', guided: true, changes: {}, me: cleanProfile(), quiet: false, breakMinutes: 50, memory: true, diary: true, festivals: true, tools: true, tasks: true, tasksPerDay: 10, care: true,
  outfit: 'auto', autoHide: true, height: 240, openAtLogin: false, autoUpdate: true, origin: null, edge: null, greeted: null, unread: null, crib: false, follow: false, hush: true, noteAt: null,
})

const tidyPoint = (raw) => (Number.isFinite(raw?.x) && Number.isFinite(raw?.y) ? { x: Math.round(raw.x), y: Math.round(raw.y) } : null)

/** 设置文件可能被手改过：类型不对的项用默认值 */
export function tidyConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const flag = (key) => (typeof source[key] === 'boolean' ? source[key] : DEFAULTS[key])
  return {
    ...DEFAULTS,
    character: isCharacterID(source.character) ? source.character : DEFAULTS.character,
    changes: tidyChanges(source.changes),
    language: LANGUAGE_IDS.includes(source.language) ? source.language : 'auto',
    guided: typeof source.guided === 'boolean' ? source.guided : DEFAULTS.guided,
    me: cleanProfile(source.me),
    breakMinutes: Number.isInteger(source.breakMinutes) && source.breakMinutes >= 0 ? source.breakMinutes : DEFAULTS.breakMinutes,
    tasksPerDay: Number.isInteger(source.tasksPerDay) ? Math.min(100, Math.max(1, source.tasksPerDay)) : DEFAULTS.tasksPerDay,
    outfit: ['auto', 'usual', ...Object.keys(OUTFITS)].includes(source.outfit) ? source.outfit : 'auto',
    height: Number.isInteger(source.height) && source.height >= 100 && source.height <= 400 ? source.height : DEFAULTS.height,
    origin: tidyPoint(source.origin),
    noteAt: tidyPoint(source.noteAt),
    edge: ['left', 'right'].includes(source.edge) ? source.edge : null,
    greeted: typeof source.greeted === 'string' ? source.greeted : null,
    unread: isCharacterID(source.unread?.character) && /^\d{4}-\d{2}-\d{2}$/.test(source.unread.day) ? { character: source.unread.character, day: source.unread.day } : null,
    ...Object.fromEntries(SWITCHES.map((key) => [key, flag(key)])),
  }
}

function tidyChanges(raw) {
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(Object.entries(raw).filter(([id, changes]) => isCharacterID(id) && changes && typeof changes === 'object'))
}

const BRAIN_KINDS = ['claude-code', 'codex', 'api']

/** 逐项补全；不认识的接入方式当成 Claude Code */
export function tidyBrain(brain = {}) {
  return { kind: BRAIN_KINDS.includes(brain.kind) ? brain.kind : 'claude-code', model: brain.model ?? '', path: brain.path ?? '', baseURL: brain.baseURL ?? '' }
}

/** 预设加上你改过的部分 */
export function sheetWith(preset, changes = {}) {
  const text = (key) => (typeof changes[key] === 'string' && (key !== 'name' || changes.name.trim()) ? changes[key] : preset[key])
  return { ...preset, name: text('name'), look: text('look'), persona: text('persona'), brain: tidyBrain(changes.brain ?? { ...preset.brain, path: '' }) }
}

/** 形象文件夹里写的模型：只认常见的几家，免得别人给的文件夹把你的聊天和密钥引到他自己的地址 */
function givenBrain(raw) {
  const brain = { ...tidyBrain(raw ?? {}), path: '' }
  return brain.kind !== 'api' || PROVIDERS.some(([, address]) => address === brain.baseURL) ? brain : tidyBrain()
}

const cut = (value, limit) => (typeof value === 'string' ? value.trim().slice(0, limit) : '')

/** 自己加的形象：文件夹可能是别人给的，逐项检查，也不能由它指定运行哪个程序。没有名字的不算 */
export function tidySheet(raw) {
  const name = cut(raw?.name, 20)
  if (!name) return null
  const lines = Object.entries(raw.lines && typeof raw.lines === 'object' ? raw.lines : {}).map(([key, list]) => [key, (Array.isArray(list) ? list : []).filter((line) => typeof line === 'string' && line).map((line) => line.slice(0, 200))])
  return {
    name, tagline: cut(raw.tagline, 40), look: cut(raw.look, 500), persona: cut(raw.persona, 4000), accent: /^#[0-9a-f]{6}$/i.test(raw.accent) ? raw.accent : '#D97757',
    coder: cut(raw.coder, 40) || 'Claude Code', brain: givenBrain(raw.brain), lines: Object.fromEntries(lines), outfits: raw.outfits && typeof raw.outfits === 'object' ? raw.outfits : {},
  }
}
