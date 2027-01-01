import fs from 'node:fs'
import http from 'node:http'
import { ToolPipe } from './brain/pipe.js'
import { Office } from './office.js'
import { connect } from './wire.js'
import { speakFrom } from './words.js'

/** 和桌宠约好的说法。改了就加一，两边对不上时桌宠不会用它 */
const PROTOCOL = 4
const log = (text) => process.stderr.write(`${text}\n`)

let office = null
let changing = null
let changeProxy = null

/** `proxy` 是电脑上现在用的代理。每次办事前照着换，中途开关代理也不用重启 */
function useProxy(proxy = {}) {
  changeProxy?.()
  changeProxy = http.setGlobalProxyFromEnv?.(proxy) ?? null
}

/** `words` 是「原文 → 译文」那个文件的位置，简体中文没有；`language` 是它的编号 */
function speakLike(words, language) {
  try { speakFrom(words ? JSON.parse(fs.readFileSync(words, 'utf8')) : {}, language) } catch (error) { log(`文字表读不出来：${error.message}`) }
}

/** 桌宠每次都把最新的说一遍：语言、代理 */
function adopt({ words = null, language, proxy }) {
  speakLike(words, language)
  useProxy(proxy)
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
  remind: (words) => wire.ask('remind', words),
  /** 用自己的模型 API 花了多少，账本在桌宠那边 */
  used: (used) => wire.tell('used', used),
  // 一下子变好几次的，合成一次说
  changed: () => { changing ??= setImmediate(() => { changing = null; wire.tell('changed', office.view()) }) },
}

const methods = {
  /** 第一句话。`folder` 是东西记在哪，其余的和 `settings` 一样 */
  hello: async ({ folder, ...settings }) => {
    adopt(settings)
    if (!office) {
      office = new Office({ folder, shell, makePipe: (options) => new ToolPipe(options), log })
      office.change(settings)
      await office.start()
    }
    return { protocol: PROTOCOL, node: process.version, pid: process.pid, tools: office.chatTools }
  },
  ping: () => ({ seconds: Math.round(process.uptime()), memory: process.memoryUsage.rss() }),
  settings: (settings) => { adopt(settings); office.change(settings) },
  check: ({ name, args, isTainted }) => office.check(name, args, { isTainted }),
  use: ({ name, args, isTainted }) => office.use(name, args, { isTainted }),
  arrange: (order) => office.arrange(order),
  worked: (job) => office.worked(job),
  answer: ({ id, call, answer }) => office.answer(id, call, answer),
  stop: ({ id }) => office.stop(id),
  retry: ({ id }) => office.retry(id),
  dismiss: ({ id }) => office.dismiss(id),
  forget: ({ owner }) => office.forget(owner),
}

// 桌宠先走了，回话写不出去，跟着退出就好
process.stdout.on('error', () => process.exit(0))
const wire = connect({ input: process.stdin, output: process.stdout, methods, log })
/** 走之前记一笔是正常放下的 */
function leave() {
  office?.close()
  process.exit(0)
}
process.on('SIGTERM', leave)
await wire.ended
leave()
