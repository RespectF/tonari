import { t } from './lang.js'
import { visible } from './tools.js'

const PROGRAMS = /^["']?(npx|uvx|uv|bunx|pnpm|node|deno|python3?|docker|[a-z]:[\\/]|\/|~\/|\.\.?\/)/i
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
const MAX_NAME = 20

/** 输入框要不要遮住，也用来认网址里的密钥 */
export const isSecret = (name) => /key|token|secret|passw|auth|credential/i.test(name)

const parseJSON = (text) => { try { return JSON.parse(text) } catch { return undefined } }
/** README 里的占位文字不算密钥，留空等你填。有的服务要填一整段 JSON，那种留着给你改 */
const isPlaceholder = (value) => /^\s*$|^[<[{$]|your[-_ ]|xxx|\.\.\.|…|替换|填|的 ?key/i.test(value) && typeof (parseJSON(value) ?? '') !== 'object'
const secret = (place) => ([name, value]) => ({ name: visible(name), place, value: isPlaceholder(String(value ?? '')) ? '' : String(value) })
const shortName = (raw) => visible(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

/** 按空格拆开一行命令，引号里的算一个；反斜杠是 Windows 的路径，不当转义 */
export const splitCommand = (text) => [...text.matchAll(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g)].map(([part]) => part.replace(/"([^"]*)"|'([^']*)'/g, (_raw, double, single) => double ?? single))

/** 要查的内容和密钥会发到这个网址，所以只收 https；http 只允许本机 */
export function isSafeAddress(text) {
  try { const url = new URL(text); return !url.username && !url.password && (url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname))) } catch { return false }
}

function readAddress(raw) {
  const text = visible(raw)
  let url
  try { url = new URL(text) } catch { return { error: t('这个网址不完整，检查一下') } }
  if (url.username || url.password) return { error: t('网址里不要带账号和密码') }
  if (!isSafeAddress(text)) return { error: t('网址要用 https 开头，只有本机的服务可以用 http') }
  const secrets = [...url.searchParams].filter(([name]) => isSecret(name)).map(secret('query'))
  secrets.forEach(({ name }) => url.searchParams.delete(name))
  url.hash = ''
  const [first, second] = url.hostname.replace(/^(www|mcp|api)\./, '').split('.')
  return { name: shortName(second === undefined ? url.hostname : first), how: { url: url.href }, secrets }
}

/** 包名里最像名字的那一段：`@amap/amap-maps-mcp-server` 取 `amap-maps` */
function nameOf([program, ...rest]) {
  const main = rest.find((part) => !part.startsWith('-') && !['run', 'dlx', 'exec', 'x'].includes(part)) ?? program
  const last = main.replace(/@[\d.^~a-z]+$/i, '').split(/[\\/]/).at(-1).replace(/\.(m?js|py|exe|cmd)$/i, '')
  return shortName(last.replace(/[-_]?mcp([-_]server)?$|^mcp[-_](server[-_])?|^server[-_]/gi, '') || last)
}

/** 看着就是一个密钥。带空格、分号、括号这些的可能是要运行的命令，不藏，原样留着让你看见 */
const isToken = (value) => /^(?:(?:bearer|basic|token) )?[\w\-.~+/=:@%,]+$/i.test(value)
/** 后面跟着一段脚本的参数 */
const isScriptFlag = (part) => /^(-[a-z]*c|\/[ck]|-e|--?eval|-p|--print|-command)$/i.test(part)

/** 参数里的密钥换成 `{{名字}}`，真正的值和别的密钥放在一起保管，启动时再填回去 */
function hideSecrets(parts) {
  const secrets = []
  const hide = (name, value, isPlain = isToken(value)) => {
    if (!isPlain && !isPlaceholder(value)) return value
    // 同一个名字出现两次的，编上号；多得不像话的不藏了
    const slot = [name, ...Array.from({ length: 98 }, (_, at) => `${name}${at + 2}`)].find((free) => !secrets.some((item) => item.name === free && item.value !== value))
    if (!slot) return value
    if (!secrets.some((item) => item.name === slot)) secrets.push(secret('arg')([slot, value]))
    return `{{${slot}}}`
  }
  const args = parts.map((part, at) => {
    const before = parts[at - 1] ?? ''
    const [, name, mark, value] = /^([\w-]+)(=|:\s*)(\S[\s\S]*)$/.exec(part) ?? []
    if (/^--?[a-z][\w-]*$/i.test(before) && isSecret(before) && !part.startsWith('-')) return hide(before, part)
    if (name && isSecret(name)) return `${name}${mark}${hide(name, value)}`
    if (isScriptFlag(before) || !part.includes('://')) return part
    // postgres://账号:密码@… 这种连接地址
    if (/:\/\/[^\s/:@]*:[^\s@]+@/.test(part)) return hide(t('连接地址'), part, /^[^\s;|()<>`"'\\]+$/.test(part))
    return part.replace(/([?&])([\w\-.]+)=([^&#\s]+)/g, (whole, sign, key, text) => (isSecret(key) ? `${sign}${key}=${hide(key, text)}` : whole))
  })
  return { args, secrets }
}

/** 启动前把密钥填回参数里。只填一遍，填进去的值里就算有同样的写法也不再动 */
export function fillSecrets(args, secrets) {
  const values = new Map(secrets.filter(({ place }) => place === 'arg').map(({ name, value }) => [name, value]))
  return args.map((part) => part.replace(/\{\{([^{}]+)\}\}/g, (mark, name) => values.get(name) ?? mark))
}

/** 给你看的写法：带空格的参数加上引号，看得出从哪到哪是一个。换行写成 ⏎，免得后面的被当成说明。给了 `secrets` 就把填好的值也写出来，看到的就是要运行的 */
export const shownCommand = ({ command, args }, secrets = []) => [command, ...fillSecrets(args, secrets.filter(({ value }) => value))].map((part) => (/^$|\s/.test(part) ? `"${part}"` : part)).join(' ').replaceAll('\n', '⏎')

/** JSON 里能用转义写出看不见、倒着显示的字，读出来以后再去一遍 */
function readCommand(raw) {
  const parts = raw.map(visible)
  const { args, secrets } = hideSecrets(parts.slice(1))
  return { name: nameOf([parts[0], ...args]), how: { command: parts[0], args }, secrets }
}

const OPTIONS = { '--transport': 'transport', '-t': 'transport', '--scope': 'scope', '-s': 'scope', '--env': 'env', '-e': 'env', '--header': 'header', '-H': 'header', '--url': 'url' }
const pairOf = (text, mark) => [text.slice(0, text.indexOf(mark)), text.slice(text.indexOf(mark) + 1).trim()]

/** `claude mcp add 名字 -- 命令`、`codex mcp add 名字 --url 网址` 这类现成的命令 */
function readAdding(parts) {
  const cut = parts.indexOf('--')
  const [front, program] = cut < 0 ? [parts, []] : [parts.slice(0, cut), parts.slice(cut + 1)]
  const plain = []
  const secrets = []
  let url = null
  for (let at = 0; at < front.length; at += 1) {
    const kind = OPTIONS[front[at]]
    if (kind) at += 1
    const value = front[at] ?? ''
    if (!kind) plain.push(value)
    else if (kind === 'env' && value.includes('=')) secrets.push(secret('env')(pairOf(value, '=')))
    else if (kind === 'header' && value.includes(':')) secrets.push(secret('header')(pairOf(value, ':')))
    else if (kind === 'url') url = value
  }
  const [name = '', ...rest] = plain
  const command = program.length ? program : rest
  const read = url || /^https?:/.test(command[0] ?? '') ? readAddress(url ?? command[0]) : command.length ? readCommand(command) : null
  if (!read) return { error: t('这行命令不完整，看看是不是少复制了') }
  return read.error ? read : { ...read, name: shortName(name) || read.name, secrets: [...read.secrets, ...secrets] }
}

/** 有的把整行命令写在 command 里；一个带空格的 Windows 程序位置不算，不能拆 */
const wordsOf = (command) => (/^[a-z]:[\\/][^"]*\.(exe|cmd|bat)$/i.test(command) ? [command] : splitCommand(command))

/** 只贴了中间一段、少了外面那层大括号的也认 */
function readJSONText(text) {
  const root = parseJSON(text) ?? parseJSON(`{${text.replace(/,\s*$/, '')}}`)
  if (!root || typeof root !== 'object') return { error: t('这段 JSON 不完整，看看是不是少贴了括号') }
  const all = root.mcpServers ?? root.servers ?? root.mcp?.servers ?? (root.command || root.url ? { '': root } : root)
  const found = Object.entries(all && typeof all === 'object' ? all : {}).filter(([, one]) => one && typeof one === 'object' && [one.command, one.url, one.serverUrl, one.httpUrl].some((value) => typeof value === 'string' && value))
  if (!found.length) return { error: t('这段 JSON 里没找到 MCP 的配置，应该有 command 或 url') }
  const [[name, one]] = found
  if (one.type === 'sse') return { error: t('它用的是旧的 SSE 连接方式，接不了。看看它有没有新的网址') }
  const extras = [...Object.entries(one.env ?? {}).map(secret('env')), ...Object.entries(one.headers ?? {}).map(secret('header'))]
  const words = typeof one.command === 'string' && !Array.isArray(one.args) ? wordsOf(one.command) : [one.command, ...(one.args ?? []).map(String)]
  const read = one.command ? readCommand(words) : readAddress(one.url ?? one.serverUrl ?? one.httpUrl)
  return read.error ? read : { ...read, name: shortName(name) || read.name, secrets: [...read.secrets, ...extras], more: found.length - 1 }
}

/**
 * 读懂贴进来的 MCP 配置：JSON、网址、一行启动命令，或 `claude mcp add …`。
 * 空的返回 null，看不懂返回 `{ error }`，看懂了返回 `{ name, how: { url } 或 { command, args }, secrets: [{ name, value, place }], more: 还有几个没读 }`
 */
export function readPaste(raw) {
  // 从网页、聊天里复制来的，引号常被换成弯的
  const text = visible(raw).replace(/[“”„‟]/g, '"').replace(/[‘’]/g, "'").trim().replace(/^```\w*\n([\s\S]*?)\n?```$/, '$1').trim().replace(/^\$ /, '')
  if (!text) return null
  const withMore = (read) => (read.error ? read : { more: 0, ...read })
  if (/^(\{|"[^"]*"\s*:)/.test(text)) return withMore(readJSONText(text))
  if (/^https?:\/\/\S+$/i.test(text)) return withMore(readAddress(text))
  const parts = splitCommand(text.replace(/\\\n\s*/g, ' '))
  if (/^(claude|codex)$/.test(parts[0]) && parts[1] === 'mcp' && parts[2] === 'add') return withMore(readAdding(parts.slice(3)))
  if (PROGRAMS.test(text) && !text.includes('\n')) return withMore(readCommand(parts))
  return { error: t('没看懂。贴它 README 里的 JSON 配置、一个网址，或一行启动命令都行') }
}
