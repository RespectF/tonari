import { setTimeout } from 'node:timers/promises'

/** 单条消息最多这么大，和 Mac 版的 `maxWireBytes` 一致 */
const MAX_BYTES = 8_000_000
const NEWLINE = 0x0a
/** 桌宠走了之后，手上的事最多再等这么久 */
const GRACE_MS = 1000

/** 送来的数据拼成一行行。只认 `\n`：系统自带的 readline 会把文字里的 U+2028 也当成换行，把一条消息切断 */
export function lineReader(maxBytes = MAX_BYTES) {
  let pending = []
  let size = 0
  const take = () => {
    const line = Buffer.concat(pending).toString('utf8')
    pending = []
    size = 0
    return line
  }
  return (chunk) => {
    const lines = []
    let from = 0
    const checked = (more) => { if (size + more > maxBytes) throw new Error('一条消息太长了') }
    for (let at = chunk.indexOf(NEWLINE); at >= 0; at = chunk.indexOf(NEWLINE, from)) {
      checked(at - from)
      pending.push(chunk.subarray(from, at))
      lines.push(take())
      from = at + 1
    }
    const rest = chunk.subarray(from)
    checked(rest.length)
    size += rest.length
    if (rest.length) pending.push(rest)
    return lines
  }
}

const isMessage = (message) => Boolean(message) && typeof message === 'object' && !Array.isArray(message)

function parse(line) {
  try { return JSON.parse(line) } catch { return null }
}

/**
 * 一行一条 JSON-RPC，和桌宠互相问、互相答。`methods` 是这边能办的事：名字 → 办法。
 * `ask(名字, 参数)` 问对方并等回话，`tell(名字, 参数)` 说一声不用回。
 * `ended`：对方关掉输入（正常退出或被强行结束）时，手上的事回完话就返回，一直没办完的不等。
 */
export function connect({ input, output, methods, log, graceMs = GRACE_MS }) {
  const waiting = new Map()
  let count = 0
  const write = (body) => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...body })}\n`)
  const ask = (method, params = {}) => new Promise((resolve, reject) => {
    count += 1
    waiting.set(count, { resolve, reject })
    write({ id: count, method, params })
  })
  return { ask, tell: (method, params = {}) => write({ method, params }), ended: listen({ input, methods, log, graceMs, write, waiting }) }
}

/** 办砸了、结果写不成 JSON，都回一个错误，不能让整个核心跟着倒 */
async function answer({ id, method, params = {} }, methods, write) {
  const say = (body) => { if (id !== undefined) write({ id, ...body }) }
  if (!Object.hasOwn(methods, method)) return say({ error: { code: -32601, message: `没有「${method}」` } })
  try { return say({ result: (await methods[method](params)) ?? null }) } catch (error) { return say({ error: { code: -32000, message: String(error?.message ?? error) } }) }
}

function settle({ id, error, result }, waiting) {
  const asked = waiting.get(id)
  if (!asked) return false
  waiting.delete(id)
  if (error) asked.reject(new Error(String(error.message ?? '没说原因'))); else asked.resolve(result ?? null)
  return true
}

async function listen({ input, methods, log, graceMs, write, waiting }) {
  const read = lineReader()
  const busy = new Set()
  const take = (line) => {
    const message = parse(line)
    if (isMessage(message) && typeof message.method === 'string') {
      const work = answer(message, methods, write).finally(() => busy.delete(work))
      busy.add(work)
    } else if (!isMessage(message) || !settle(message, waiting)) log('有一行看不懂，跳过了')
  }
  // 对方被强行结束时，管道可能是断掉而不是正常关上，一样当成走了
  try { for await (const chunk of input) read(chunk).filter(Boolean).forEach(take) } catch (error) { log(`输入断了：${error.message}`) }
  await Promise.race([Promise.all(busy), setTimeout(graceMs, null, { ref: false })])
}
