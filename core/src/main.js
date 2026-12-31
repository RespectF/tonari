import fs from 'node:fs'
import http from 'node:http'
import { ToolPipe } from './brain/pipe.js'
import { TaskDesk } from './task/desk.js'
import { TaskShelf } from './task/shelf.js'
import { connect } from './wire.js'
import { speakFrom } from './words.js'

/** 和桌宠约好的说法。改了就加一，两边对不上时桌宠不会用它 */
const PROTOCOL = 2
const log = (text) => process.stderr.write(`${text}\n`)

let desk = null
let changing = null
let changeProxy = null

/** `proxy` 是电脑上现在用的代理。每次办事前照着换，中途开关代理也不用重启 */
function useProxy(proxy = {}) {
  changeProxy?.()
  changeProxy = http.setGlobalProxyFromEnv?.(proxy) ?? null
}

/** `words` 是「原文 → 译文」那个文件的位置，简体中文没有 */
function speakLike(words) {
  try { speakFrom(words ? JSON.parse(fs.readFileSync(words, 'utf8')) : {}) } catch (error) { log(`文字表读不出来：${error.message}`) }
}

const shell = {
  prepare: async (id, owner) => { const { proxy, ...setup } = await wire.ask('prepare', { id, owner }); useProxy(proxy); return setup },
  look: (name, args, how) => wire.ask('look', { name, args, ...how }),
  /** 喊停也要告诉桌宠，它那边可能正等着外面的服务回话 */
  run: (name, args, { signal, ...how }) => {
    const drop = () => wire.tell('drop', { step: how.step })
    signal.addEventListener('abort', drop, { once: true })
    return wire.ask('run', { name, args, ...how }).finally(() => signal.removeEventListener('abort', drop))
  },
  report: (result) => wire.ask('report', result),
  // 一下子变好几次的，合成一次说
  changed: () => { changing ??= setImmediate(() => { changing = null; wire.tell('changed', { tasks: desk.view() }) }) },
}

const methods = {
  /** 第一句话。`folder` 是交代的事记在哪 */
  hello: async ({ folder, words = null, perDay, owner = null }) => {
    speakLike(words)
    if (!desk) {
      desk = new TaskDesk({ shelf: new TaskShelf({ folder, log }), shell, makePipe: (options) => new ToolPipe(options), log, perDay })
      desk.change({ owner })
      await desk.start()
    }
    return { protocol: PROTOCOL, node: process.version, pid: process.pid, tools: desk.chatTools }
  },
  ping: () => ({ seconds: Math.round(process.uptime()), memory: process.memoryUsage.rss() }),
  settings: ({ words = null, perDay, owner }) => { speakLike(words); desk.change({ perDay, owner }) },
  use: ({ name, args, isTainted }) => desk.use(name, args, { isTainted }),
  answer: ({ id, call, answer }) => desk.answer(id, call, answer),
  stop: ({ id }) => desk.stop(id),
  retry: ({ id }) => desk.retry(id),
  dismiss: ({ id }) => desk.dismiss(id),
  forget: ({ owner }) => desk.forget(owner),
}

// 桌宠先走了，回话写不出去，跟着退出就好
process.stdout.on('error', () => process.exit(0))
const wire = connect({ input: process.stdin, output: process.stdout, methods, log })
/** 走之前记一笔是正常放下的 */
function leave() {
  desk?.close()
  process.exit(0)
}
process.on('SIGTERM', leave)
await wire.ended
leave()
