import fs from 'node:fs/promises'
import path from 'node:path'
import { app, dialog, net, shell } from 'electron'
import { PROVIDERS, apiBase, describeFailure, describeStatus, endpoint } from '../../../core/src/brain/api.js'
import { SIZES, SWITCHES, sheetWith, tidyBrain } from '../core/config.js'
import { whenOf } from '../core/followup.js'
import { addNote, clearNotes, removeNote, updateNote } from '../core/memory.js'
import { OUTFITS } from '../core/outfit.js'
import { cleanProfile, parseAge } from '../core/profile.js'
import { LANGUAGE_IDS, t } from '../core/lang.js'
import { answerCalls } from './calls.js'

const CHOICES = { language: (value) => value === 'auto' || LANGUAGE_IDS.includes(value), breakMinutes: (value) => [0, 25, 50, 90].includes(value), outfit: (value) => ['auto', 'usual', ...Object.keys(OUTFITS)].includes(value), tasksPerDay: (value) => [3, 10, 30].includes(value), height: (value) => SIZES.some(([, height]) => height === value) }
const text = (value, limit) => String(value ?? '').trim().slice(0, limit)

/** 只留下和预设不同的，以后预设更新了没改过的部分能跟着变 */
function changesFrom(preset, form) {
  const base = sheetWith(preset)
  const next = { name: text(form.name, 20), look: text(form.look, 500), persona: text(form.persona, 4000), brain: tidyBrain(form.brain) }
  const changed = Object.entries(next).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key]))
  return changed.length ? Object.fromEntries(changed) : null
}

async function listModels(vault, baseURL, typedKey) {
  const base = apiBase(baseURL)
  const key = text(typedKey, 400) || vault.read(baseURL)
  const read = async () => {
    const response = await net.fetch(endpoint(base, 'models'), { redirect: 'error', headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(describeStatus(response.status))
    return (await response.json())?.data
  }
  const list = await read().catch((error) => { throw new Error(describeFailure(error)) })
  return (Array.isArray(list) ? list : []).map((item) => String(item?.id ?? '')).filter(Boolean).sort().slice(0, 300)
}

/** 把你挑的一张图变成新形象；没挑就返回 null。`parse` 在隔离的页面里裁掉空白 */
async function addFigure({ controller, settings, parse }) {
  const { filePaths: [file] } = await dialog.showOpenDialog(settings.window, { title: t('选一张透明底的人物图'), properties: ['openFile'], filters: [{ name: t('透明底图片'), extensions: ['png', 'webp'] }] })
  if (!file) return null
  if ((await fs.stat(file)).size > 50e6) throw new Error(t('这张图太大了，换一张 50 MB 以内的'))
  const { png, isOpaque, isEmpty } = await parse({ kind: 'figure', bytes: new Uint8Array(await fs.readFile(file)) }).catch(() => { throw new Error(t('这张图读不出来，换一张 PNG 试试')) })
  if (isOpaque) throw new Error(t('这张图不是透明底。先用抠图工具去掉背景，存成 PNG 再选'))
  if (isEmpty) throw new Error(t('这张图是空的，换一张试试'))
  const { brain } = controller.sheet
  return controller.addPerson({ png: Buffer.from(png), name: path.parse(file).name.trim().slice(0, 20) || t('新朋友'), brain })
}

/** 设置窗口打开时要显示的全部内容 */
function overview({ controller, vault, connector }) {
  const { people } = controller
  return {
    version: app.getVersion(), config: controller.config, providers: PROVIDERS, sizes: SIZES, outfits: Object.fromEntries(people.closet(controller.config.character).map((id) => [id, OUTFITS[id]])),
    notes: controller.memory.book.notes, heard: controller.heard, cares: controller.care.book.items.map((item) => ({ id: item.id, about: item.about, when: whenOf(item) })),
    command: `powershell -NoProfile -ExecutionPolicy Bypass -File "${connector}"`,
    people: people.ids.map((id) => {
      const sheet = sheetWith(people.presets[id], controller.config.changes[id])
      const { name, tagline, look, persona, accent, brain } = sheet
      return { id, name, tagline, look, persona, accent, brain, portrait: people.portrait(id), isOwn: people.isOwn(id), isChanged: Boolean(controller.config.changes[id]), hasKey: brain.kind === 'api' && vault.has(brain.baseURL) }
    }),
  }
}

export function registerSettings({ controller, vault, settings, connector, parse }) {
  const { people } = controller
  const valid = (id) => { if (!people.has(id)) throw new Error('没有这个角色') }
  const keepKey = (brain, key) => { if (brain.kind === 'api' && text(key, 400)) vault.save(brain.baseURL, text(key, 400)) }

  const calls = {
    'settings:get': () => {
      // 图片文件夹你随时可能改过，先重新认一遍
      controller.recheck()
      return overview({ controller, vault, connector })
    },
    'settings:update': (changes) => {
      const allowed = Object.entries(changes ?? {}).filter(([key, value]) => (SWITCHES.includes(key) ? typeof value === 'boolean' : CHOICES[key]?.(value)))
      controller.update(Object.fromEntries(allowed))
      if ('openAtLogin' in (changes ?? {})) app.setLoginItemSettings({ openAtLogin: controller.config.openAtLogin })
    },
    'settings:save-character': ({ id, form, isActive }) => {
      valid(id)
      const brain = tidyBrain(form.brain)
      if (brain.kind === 'api') apiBase(brain.baseURL)
      keepKey(brain, form.key)
      controller.reshape(id, changesFrom(people.presets[id], form))
      if (isActive) controller.switchTo(id)
    },
    'settings:reset-character': (id) => { valid(id); controller.reshape(id, null) },
    'settings:try': ({ id, form }) => {
      valid(id)
      keepKey(tidyBrain(form.brain), form.key)
      return controller.trial(id, changesFrom(people.presets[id], form) ?? {})
    },
    'settings:add-figure': () => addFigure({ controller, settings, parse }),
    'settings:open-figure': (id) => { if (people.isOwn(id)) shell.openPath(people.folder(id)) },
    'settings:remove-figure': (id) => controller.removePerson(id, (folder) => shell.trashItem(folder)),
    'settings:stop-caring': (id) => controller.stopCaring(id),
    'usage:get': () => controller.usage.view(),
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
  answerCalls(calls)
  controller.on('people', () => settings.refresh())
  controller.usage.on('change', () => settings.send('usage:changed'))
}
