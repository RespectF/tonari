import { cleanProfile } from './profile.js'
import { OUTFITS } from './outfit.js'

export const SIZES = [['小', 180], ['中', 240], ['大', 320]]
export const CHARACTER_IDS = ['claude', 'chatgpt', 'deepseek']

export const DEFAULTS = Object.freeze({
  character: 'claude', changes: {}, me: cleanProfile(), quiet: false, breakMinutes: 50, memory: true, diary: true, festivals: true,
  outfit: 'auto', autoHide: true, height: 240, openAtLogin: false, origin: null, edge: null, greeted: null, unread: null,
})

/** 设置文件可能被手改过：类型不对的项用默认值 */
export function tidyConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const flag = (key) => (typeof source[key] === 'boolean' ? source[key] : DEFAULTS[key])
  return {
    ...DEFAULTS,
    character: CHARACTER_IDS.includes(source.character) ? source.character : DEFAULTS.character,
    changes: tidyChanges(source.changes),
    me: cleanProfile(source.me),
    breakMinutes: Number.isInteger(source.breakMinutes) && source.breakMinutes >= 0 ? source.breakMinutes : DEFAULTS.breakMinutes,
    outfit: ['auto', 'usual', ...Object.keys(OUTFITS)].includes(source.outfit) ? source.outfit : 'auto',
    height: Number.isInteger(source.height) && source.height >= 100 && source.height <= 400 ? source.height : DEFAULTS.height,
    origin: Number.isFinite(source.origin?.x) && Number.isFinite(source.origin?.y) ? { x: Math.round(source.origin.x), y: Math.round(source.origin.y) } : null,
    edge: ['left', 'right'].includes(source.edge) ? source.edge : null,
    greeted: typeof source.greeted === 'string' ? source.greeted : null,
    unread: CHARACTER_IDS.includes(source.unread?.character) && /^\d{4}-\d{2}-\d{2}$/.test(source.unread.day) ? { character: source.unread.character, day: source.unread.day } : null,
    ...Object.fromEntries(['quiet', 'memory', 'diary', 'festivals', 'autoHide', 'openAtLogin'].map((key) => [key, flag(key)])),
  }
}

function tidyChanges(raw) {
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(CHARACTER_IDS.filter((id) => raw[id] && typeof raw[id] === 'object').map((id) => [id, raw[id]]))
}

const BRAIN_KINDS = ['claude-code', 'api']

/** Windows 版还接不了 Codex 聊天，小缇默认改用 OpenAI 接口 */
export function windowsBrain(brain = {}) {
  if (brain.kind === 'codex') return { kind: 'api', model: '', path: '', baseURL: 'https://api.openai.com/v1' }
  return { kind: BRAIN_KINDS.includes(brain.kind) ? brain.kind : 'claude-code', model: brain.model ?? '', path: brain.path ?? '', baseURL: brain.baseURL ?? '' }
}

/** 预设加上你改过的部分 */
export function sheetWith(preset, changes = {}) {
  const text = (key) => (typeof changes[key] === 'string' && (key !== 'name' || changes.name.trim()) ? changes[key] : preset[key])
  return { ...preset, name: text('name'), look: text('look'), persona: text('persona'), brain: windowsBrain(changes.brain ?? { ...preset.brain, path: '' }) }
}
