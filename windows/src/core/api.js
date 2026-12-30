export const PROVIDERS = [
  ['DeepSeek', 'https://api.deepseek.com/v1'], ['OpenAI', 'https://api.openai.com/v1'], ['Kimi', 'https://api.moonshot.cn/v1'],
  ['通义千问', 'https://dashscope.aliyuncs.com/compatible-mode/v1'], ['OpenRouter', 'https://openrouter.ai/api/v1'], ['本机 Ollama', 'http://localhost:11434/v1'],
]
const LOCAL = ['localhost', '127.0.0.1', '[::1]']

/** 密钥会发往这个地址，所以只收 https；http 只允许本机 */
export function apiBase(text) {
  const trimmed = String(text ?? '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  let url
  try { url = new URL(trimmed) } catch { throw new Error('接口地址不对，应该像 https://api.deepseek.com/v1') }
  if (url.username || url.password || url.search || url.hash) throw new Error('接口地址里不要带账号、密钥或参数')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url))) throw new Error('接口地址要用 https 开头，只有本机的服务可以用 http')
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

/** 流式回复的一行：返回 `{ delta }`、`{ done: true }`、`{ error }` 或 null */
export function parseSSE(line) {
  if (!line.startsWith('data:')) return null
  const body = line.slice(5).trim()
  if (body === '[DONE]') return { done: true }
  try {
    const root = JSON.parse(body)
    if (root.error) return { error: root.error.message ?? '服务出错了' }
    const delta = root.choices?.[0]?.delta?.content
    return delta ? { delta } : null
  } catch {
    return null
  }
}

export function describeStatus(status, detail) {
  if (status === 401 || status === 403) return '密钥不对或没有权限，在设置里检查一下'
  if (status === 402) return '账户余额不足，去服务商那边充值'
  if (status === 404) return '接口地址或模型名不对，在设置里检查一下'
  if (status === 429) return '请求太多或额度用完了，过一会儿再试'
  if (status >= 500) return '服务商那边出错了，过一会儿再试'
  return `接口返回 ${status}${detail ? `：${detail.slice(0, 120)}` : ''}`
}
