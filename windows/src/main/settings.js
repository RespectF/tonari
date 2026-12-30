import path from 'node:path'
import { app, ipcMain, net } from 'electron'
import { PROVIDERS, apiBase, describeStatus, endpoint } from '../core/api.js'
import { CHARACTER_IDS, SIZES, sheetWith, windowsBrain } from '../core/config.js'
import { addNote, clearNotes, removeNote, updateNote } from '../core/memory.js'
import { OUTFITS } from '../core/outfit.js'
import { cleanProfile, parseAge } from '../core/profile.js'

const SWITCHES = ['quiet', 'memory', 'diary', 'festivals', 'autoHide', 'openAtLogin']
const CHOICES = { breakMinutes: (value) => [0, 25, 50, 90].includes(value), outfit: (value) => ['auto', 'usual', ...Object.keys(OUTFITS)].includes(value), height: (value) => SIZES.some(([, height]) => height === value) }
const text = (value, limit) => String(value ?? '').trim().slice(0, limit)

/** 只留下和预设不同的，以后预设更新了没改过的部分能跟着变 */
function changesFrom(preset, form) {
  const base = sheetWith(preset)
  const next = { name: text(form.name, 20), look: text(form.look, 500), persona: text(form.persona, 4000), brain: windowsBrain(form.brain) }
  const changed = Object.entries(next).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key]))
  return changed.length ? Object.fromEntries(changed) : null
}

async function listModels(vault, baseURL, typedKey) {
  const base = apiBase(baseURL)
  const key = text(typedKey, 400) || vault.read(baseURL)
  const response = await net.fetch(endpoint(base, 'models'), { redirect: 'error', headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(describeStatus(response.status))
  const list = (await response.json()).data
  return (Array.isArray(list) ? list : []).map((item) => String(item?.id ?? '')).filter(Boolean).sort().slice(0, 300)
}

export function registerSettings({ controller, vault, settings, pluginFolder }) {
  const connector = path.join(pluginFolder, 'scripts', 'connect.ps1')
  const valid = (id) => { if (!CHARACTER_IDS.includes(id)) throw new Error('没有这个角色') }
  const keepKey = (brain, key) => { if (brain.kind === 'api' && text(key, 400)) vault.save(brain.baseURL, text(key, 400)) }

  const calls = {
    'settings:get': () => ({
      version: app.getVersion(), config: controller.config, providers: PROVIDERS, sizes: SIZES, outfits: OUTFITS, notes: controller.memory.book.notes, heard: controller.heard,
      command: `powershell -NoProfile -ExecutionPolicy Bypass -File "${connector}"`,
      people: CHARACTER_IDS.map((id) => {
        const sheet = sheetWith(controller.presets[id], controller.config.changes[id])
        const { name, tagline, look, persona, accent, brain } = sheet
        return { id, name, tagline, look, persona, accent, brain, isChanged: Boolean(controller.config.changes[id]), hasKey: brain.kind === 'api' && vault.has(brain.baseURL) }
      }),
    }),
    'settings:update': (changes) => {
      const allowed = Object.entries(changes ?? {}).filter(([key, value]) => (SWITCHES.includes(key) ? typeof value === 'boolean' : CHOICES[key]?.(value)))
      controller.update(Object.fromEntries(allowed))
      if ('openAtLogin' in (changes ?? {})) app.setLoginItemSettings({ openAtLogin: controller.config.openAtLogin })
    },
    'settings:save-character': ({ id, form, isActive }) => {
      valid(id)
      const brain = windowsBrain(form.brain)
      if (brain.kind === 'api') apiBase(brain.baseURL)
      keepKey(brain, form.key)
      controller.reshape(id, changesFrom(controller.presets[id], form))
      if (isActive) controller.switchTo(id)
    },
    'settings:reset-character': (id) => { valid(id); controller.reshape(id, null) },
    'settings:try': ({ id, form }) => {
      valid(id)
      keepKey(windowsBrain(form.brain), form.key)
      return controller.trial(id, changesFrom(controller.presets[id], form) ?? {})
    },
    'settings:key': (baseURL) => { try { return vault.has(baseURL) } catch { return false } },
    'settings:forget-key': (baseURL) => vault.remove(baseURL),
    'settings:models': ({ baseURL, key }) => listModels(vault, baseURL, key),
    'settings:me': (form) => controller.update({ me: cleanProfile({ ...form, age: parseAge(form.age) }) }),
    'settings:memory': ({ action, id, text: value }) => {
      const now = Date.now()
      const edits = { add: (book) => addNote(book, value, now), update: (book) => updateNote(book, id, value), remove: (book) => removeNote(book, id), clear: (book) => clearNotes(book, now) }
      if (!edits[action]) throw new Error('没有这个操作')
      controller.editMemory(edits[action])
    },
  }
  // 出错时把原因交给界面显示，不让它变成看不懂的英文
  for (const [name, handler] of Object.entries(calls)) {
    ipcMain.handle(name, async (_event, value) => {
      try { return { value: await handler(value) } } catch (error) { return { error: error.message } }
    })
  }
  controller.on('people', () => settings.refresh())
}
