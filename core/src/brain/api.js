import { msg, t } from '../words.js'

export const PROVIDERS = [
  ['DeepSeek', 'https://api.deepseek.com/v1'], ['OpenAI', 'https://api.openai.com/v1'], ['Kimi', 'https://api.moonshot.cn/v1'],
  [msg('通义千问'), 'https://dashscope.aliyuncs.com/compatible-mode/v1'], ['OpenRouter', 'https://openrouter.ai/api/v1'], [msg('本机 Ollama'), 'http://localhost:11434/v1'],
]
const LOCAL = ['localhost', '127.0.0.1', '[::1]']

/** 密钥会发往这个地址，所以只收 https；http 只允许本机 */
export function apiBase(text) {
  const trimmed = String(text ?? '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  let url
  try { url = new URL(trimmed) } catch { throw new Error(t('接口地址不对，应该像 https://api.deepseek.com/v1')) }
  if (url.username || url.password || url.search || url.hash) throw new Error(t('接口地址里不要带账号、密钥或参数'))
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url))) throw new Error(t('接口地址要用 https 开头，只有本机的服务可以用 http'))
  return url
}

export const isLocal = (url) => LOCAL.includes(url.hostname)
export const endpoint = (url, path) => `${url.href.replace(/\/+$/, '')}/${path}`

/** 把零碎的数据拼成整行；汉字可能被切在两块数据中间，用流式解码 */
export function lineReader() {
  const decoder = new TextDecoder()
  let pending = ''
  return (chunk) => {
    const parts = (pending + decoder.decode(chunk, { stream: true })).split('\n')
    pending = parts.pop()
    return parts.map((line) => line.replace(/\r$/, '')).filter(Boolean)
  }
}

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null)

/** 这次请求用了多少 token；没说返回 null。命中缓存的那部分各家写在不同地方，Kimi 把整份放在 `choices` 里 */
export function readUsage(root) {
  const usage = root.usage ?? root.choices?.[0]?.usage
  const [input, output] = [count(usage?.prompt_tokens), count(usage?.completion_tokens)]
  if (input === null || output === null) return null
  return { input, output, cached: count(usage.prompt_tokens_details?.cached_tokens) ?? count(usage.prompt_cache_hit_tokens) ?? count(usage.cached_tokens) ?? 0 }
}

/** 流式回复的一行：返回 `{ delta }`、`{ calls }`（零碎的工具请求）、`{ usage }`（可能和前两样一起来）、`{ done: true }`、`{ error }` 或 null */
export function parseSSE(line) {
  if (!line.startsWith('data:')) return null
  const body = line.slice(5).trim()
  if (body === '[DONE]') return { done: true }
  try {
    const root = JSON.parse(body)
    if (root.error) return { error: root.error.message ?? t('服务出错了') }
    const { content: delta, tool_calls: calls } = root.choices?.[0]?.delta ?? {}
    const usage = readUsage(root)
    const event = { ...(Array.isArray(calls) && calls.length ? { calls } : {}), ...(delta ? { delta } : {}), ...(usage ? { usage } : {}) }
    return Object.keys(event).length ? event : null
  } catch {
    return null
  }
}

export function describeStatus(status, detail) {
  if (status === 401 || status === 403) return t('密钥不对或没有权限，在设置里检查一下')
  if (status === 402) return t('账户余额不足，去服务商那边充值')
  if (status === 404) return t('接口地址或模型名不对，在设置里检查一下')
  if (status === 429) return t('请求太多或额度用完了，过一会儿再试')
  if (status >= 500) return t('服务商那边出错了，过一会儿再试')
  return detail ? t('接口返回 {status}：{detail}', { status, detail: detail.slice(0, 120) }) : t('接口返回 {status}', { status })
}

/** 没连上时系统给的是英文术语，换成看得懂的话 */
export function describeFailure(error) {
  if (error.name === 'TimeoutError') return t('等太久没有回音，检查一下网络再试')
  if (error instanceof SyntaxError) return t('这个地址返回的不是模型接口的内容，检查一下接口地址')
  if (error instanceof TypeError || /net::|fetch failed|^Attempted to redirect/i.test(error.message)) return t('连不上这个接口，检查一下网络和地址')
  return error.message
}

const MAX_CALLS = 8

/** 有的接口不给 `index`：编号换了就是新的一个，否则接着上一个 */
function indexOf(part, calls) {
  if (Number.isInteger(part?.index)) return part.index
  const isNew = part?.id && calls.length > 0 && calls.at(-1).id && calls.at(-1).id !== part.id
  return isNew ? calls.length : Math.max(0, calls.length - 1)
}

/** 工具请求是一小段一小段来的，按 `index` 拼起来；返回新的一份 */
export function joinCalls(calls, parts) {
  return parts.reduce((all, part) => {
    const index = indexOf(part, all)
    if (index < 0 || index >= MAX_CALLS) return all
    const grown = [...all, ...Array.from({ length: Math.max(0, index + 1 - all.length) }, () => ({ id: '', name: '', args: '' }))]
    const add = (old, more) => old + (typeof more === 'string' ? more : '')
    return grown.map((call, at) => (at === index ? { id: part.id || call.id, name: add(call.name, part.function?.name), args: add(call.args, part.function?.arguments) } : call))
  }, calls)
}

/** 模型偶尔会给空串或坏 JSON，按没有参数处理，由后面的校验报错 */
export function callValues({ args }) {
  try { return JSON.parse(args) } catch { return {} }
}

/** 带工具请求的这一轮要原样放回对话里，对方才认得后面的结果 */
export const replyMessage = (text, calls) => ({
  role: 'assistant', content: text, ...(calls.length ? { tool_calls: calls.map(({ id, name, args }) => ({ id, type: 'function', function: { name, arguments: args || '{}' } })) } : {}),
})
export const toolResult = (call, text) => ({ role: 'tool', tool_call_id: call.id, content: text })

/** `jpeg` 是图片的 base64 */
export const userContent = (text, jpeg) => ({ role: 'user', content: jpeg ? [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg}` } }, { type: 'text', text }] : text })

/** 工具换成 OpenAI 兼容接口的写法 */
export const asFunctions = (definitions) => definitions.map(({ name, description, inputSchema }) => ({ type: 'function', function: { name, description, parameters: inputSchema } }))
/** 外接工具的名字都带着 `编号__`，自带的没有 */
export const isOutsideName = (name) => name.includes('__')
