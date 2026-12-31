import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Stopped } from '../src/brain/stall.js'
import { TaskDesk } from '../src/task/desk.js'
import { TaskShelf } from '../src/task/shelf.js'

export const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-core-'))
export const pause = (ms = 5) => new Promise((resolve) => { setTimeout(resolve, ms) })
export async function eventually(isTrue, what = '条件') {
  for (let round = 0; round < 400; round += 1) {
    if (isTrue()) return
    await pause()
  }
  throw new Error(`等不到：${what}`)
}

const definition = (name) => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })
/** 要点头的：写笔记。别的只是查东西 */
const CARDS = { add_note: ({ title }) => ({ title: `写笔记：${title}`, detail: String(title) }), 'mail__send': ({ to }) => ({ title: '发信', detail: String(to), canAlways: true }) }

/** 假的桌宠：记下被叫去做了什么 */
export function fakeShell(more = {}) {
  const shell = {
    done: [], reports: [], views: 0, prepared: 0,
    prepare: async () => { shell.prepared += 1; return { brain: { kind: 'api' }, person: { identity: '你是「小克」。' }, definitions: ['find_files', 'add_note', 'open_app', 'cal__list', 'mail__send'].map(definition) } },
    look: async (name, args) => {
      if (args.bad) throw new Error('参数不对')
      return { question: CARDS[name]?.(args) ?? null, activity: `正在 ${name}` }
    },
    run: async (name, args, how) => { shell.done.push({ name, args, how }); return { text: `${name} 好了`, isOutside: name.includes('__') } },
    report: async (result) => { shell.reports.push(result) },
    changed: () => { shell.views += 1 },
    ...more,
  }
  return shell
}

/**
 * 假的模型：`script(用工具, 收到的话, 第几次对话)` 是它要做的事，返回最后说的话。
 * 记下每次对话收到了什么、有没有被断开
 */
export function fakeBrain(script) {
  const talks = []
  const open = (options) => {
    const talk = { options, message: null, isClosed: false }
    talks.push(talk)
    let stop
    const stopped = new Promise((_resolve, reject) => { stop = () => reject(new Stopped()) })
    stopped.catch(() => {})
    // 断开以后就不再往下做了，和真的模型一样
    const use = (name, args = {}) => (talk.isClosed ? new Promise(() => {}) : options.tools.call(name, args))
    return {
      send: (message) => { talk.message = message; return Promise.race([script(use, message, talks.length), stopped]) },
      close: () => { talk.isClosed = true; stop() }, keepAlive: () => { talk.beats = (talk.beats ?? 0) + 1 },
    }
  }
  return { open, talks }
}

export function makeDesk(script, { folder = temporary(), shell = fakeShell(), times, ...more } = {}) {
  const brain = fakeBrain(script)
  const logs = []
  const desk = new TaskDesk({ shelf: new TaskShelf({ folder, now: more.now }), shell, open: brain.open, log: (text) => logs.push(text), times: { holdMs: 5000, retryMs: [10, 10], ...times }, ...more })
  return { desk, shell, talks: brain.talks, folder, logs }
}
