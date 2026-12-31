import { spawn, spawnSync } from 'node:child_process'
import { fillSecrets } from '../core/paste.js'

/** 不认识的开场白等这么久还没回，就当它只会旧版协议 */
const PROBE_MS = 8000
/** 第一次用 npx、uvx 启动时要先下载，得等久一点 */
const CONNECT_MS = 90_000
const [CALL_MS, MAX_CALL_MS] = [90_000, 300_000]
const MAX_PAGES = 20
/** 除了官方库默认给的 PATH 这些，再带上代理和证书，别的环境变量（可能有密钥）不给 */
const PASSED = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'NPM_CONFIG_REGISTRY', 'UV_INDEX_URL', 'UV_DEFAULT_INDEX', 'PROGRAMFILES(X86)']

/** `trouble` 说明是哪种连不上：missing 没有这个程序、crashed 没启动起来、locked 要登录或密钥不对、nothing 没有这个服务、slow 太久没回、refused 它回了错误、asksMore 它还要补充信息、unreachable 其他 */
export class LinkError extends Error {
  constructor(trouble, message) { super(message); this.trouble = trouble }
}

const passed = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => PASSED.includes(name.toUpperCase())))
/** Windows 上 npx 会套着好几层程序，只关最外面那层，里面的会留下 */
const treeOf = (pids) => ['/T', '/F', ...pids.flatMap((pid) => ['/PID', String(pid)])]
/** 这会儿开着的本机程序，正在连的、正在关的也算 */
const living = new Set()

/** 退出桌宠时用：当场都关掉，不等 */
export function killAll() {
  const pids = [...living]
  living.clear()
  if (!pids.length) return
  if (process.platform === 'win32') spawnSync('taskkill', treeOf(pids), { windowsHide: true, timeout: 3000 })
  else for (const pid of pids) try { process.kill(pid) } catch { /* 已经退出了 */ }
}

const valuesAt = (secrets, place) => secrets.filter((item) => item.place === place && item.value)
/** 报错里带着密钥的话先遮住 */
const masked = (text, secrets) => secrets.filter(({ value }) => value.length >= 6).reduce((left, { value }) => left.replaceAll(value, '[···]'), text)

/** 官方库用到才读进来，不接外面的工具就不占内存 */
async function loadLibrary() {
  const [client, stdio] = await Promise.all([import('@modelcontextprotocol/client'), import('@modelcontextprotocol/client/stdio')])
  /** 换成子类，官方库就在同一个进程里试探新旧版，不会为了试探多开一个程序；顺便管着叫起来的程序，连不上时官方库自己来关，也走这里 */
  class OwnProcess extends stdio.StdioClientTransport {
    #root = null

    async start() {
      await super.start()
      const { pid } = this
      this.#root = pid
      living.add(pid)
      this._process?.once('exit', () => { living.delete(pid); this.#root = null })
    }

    /** 先请它自己退出，一秒后还在就连同它开的程序一起关掉 */
    async close() {
      const timer = setTimeout(() => { if (this.#root && process.platform === 'win32') spawn('taskkill', treeOf([this.#root]), { windowsHide: true, stdio: 'ignore' }).on('error', () => {}) }, 1000)
      try { await super.close() } finally { clearTimeout(timer) }
    }
  }
  return { ...client, OwnProcess }
}

function localTransport({ OwnProcess }, { how, secrets, folder, env }) {
  const own = Object.fromEntries(valuesAt(secrets, 'env').map(({ name, value }) => [name, value]))
  const transport = new OwnProcess({ command: how.command, args: fillSecrets(how.args, secrets), cwd: folder, stderr: 'pipe', env: { ...passed(env), ...own } })
  const said = { text: '' }
  transport.stderr.on('data', (chunk) => { said.text = (said.text + chunk).slice(-2000) })
  return { transport, said }
}

const withScheme = ({ name, value }) => [name, /^authorization$/i.test(name) && !/\s/.test(value.trim()) ? `Bearer ${value.trim()}` : value.trim()]

function remoteTransport({ StreamableHTTPClientTransport }, { how, secrets, fetch }) {
  const url = new URL(how.url)
  valuesAt(secrets, 'query').forEach(({ name, value }) => url.searchParams.set(name, value))
  const headers = Object.fromEntries(valuesAt(secrets, 'header').map(withScheme))
  // 只跟着跳到同一个网站，免得密钥被带去别处（官方库的默认做法）
  return { transport: new StreamableHTTPClientTransport(url, { fetch, requestInit: { headers }, redirectPolicy: 'same-origin' }), said: { text: '' } }
}

function troubleOf(error, said) {
  const status = error?.data?.status
  if (error?.code === 'ENOENT') return 'missing'
  if (status === 401 || status === 403) return 'locked'
  if (status === 404 || status === 405) return 'nothing'
  if (error?.code === 'REQUEST_TIMEOUT') return 'slow'
  if (/INPUT_REQUIRED/.test(error?.code)) return 'asksMore'
  if (typeof error?.code === 'number' || /CAPABILITY|UNSUPPORTED/.test(error?.code)) return 'refused'
  return said.text.trim() ? 'crashed' : 'unreachable'
}

function explain(error, said, secrets) {
  const trouble = troubleOf(error, said)
  const reason = trouble === 'crashed' ? said.text.trim() : `${error?.message ?? error}${error?.cause?.message ? `（${error.cause.message}）` : ''}`
  return new LinkError(trouble, masked(reason, secrets))
}

/** 连到一半失败的，client 可能已经撒手不管，所以两个都关 */
async function shut(client, transport) {
  await client.close().catch(() => {})
  await transport.close().catch(() => {})
}

/** 官方库试探新旧版时不理会喊停，会一直等到超时，要自己盯着：一喊停就不等了 */
async function orStopped(signal, work) {
  if (!signal) return work
  let stop
  const stopped = new Promise((_resolve, reject) => {
    stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
  })
  // 不等了以后它才报的错，没人接也不要紧
  work.catch(() => {})
  try { return await Promise.race([stopped, work]) } finally { signal.removeEventListener('abort', stop) }
}

async function attempt(library, options, mode) {
  const { how, secrets, signal, probeMs = PROBE_MS, connectMs = CONNECT_MS } = options
  const { transport, said } = how.url ? remoteTransport(library, options) : localTransport(library, options)
  const client = new library.Client({ name: 'linzhuo', version: '1' }, { capabilities: {}, listMaxPages: MAX_PAGES, versionNegotiation: { mode, probe: { timeoutMs: probeMs } } })
  // 找不到程序时，官方库只在这里说
  let missing = null
  client.onerror = (error) => { if (error?.code === 'ENOENT') missing = error }
  transport.onerror = client.onerror
  try {
    signal?.throwIfAborted()
    await orStopped(signal, client.connect(transport, { timeout: connectMs, signal }))
    const { tools } = await client.listTools(undefined, { timeout: connectMs, signal })
    return { client, transport, said, tools }
  } catch (error) {
    await shut(client, transport)
    throw Object.assign(explain(missing ?? error, said, secrets), { isSettled: missing !== null || [401, 403, 404].includes(error?.data?.status) || signal?.aborted === true })
  }
}

/** 先按上次的版本试，不行再换另一种；要登录、没有这个程序这类换了也没用的，直接报错 */
async function negotiate(library, options) {
  const [first, second] = options.isLegacy ? ['legacy', 'auto'] : ['auto', 'legacy']
  try { return await attempt(library, options, first) } catch (error) {
    if (error.isSettled) throw error
    return attempt(library, options, second).catch(() => { throw error })
  }
}

/**
 * 连上一个 MCP 服务，返回它的工具清单和调用办法。
 * `how` 是 `{ url }` 或 `{ command, args }`；`secrets` 是 `[{ name, place, value }]`；`isLegacy` 是上次记下的“只会旧版协议”。
 * 连不上抛 `LinkError`；连上后对方自己断了会调用 `onClosed`。
 */
export async function openLink({ env = process.env, ...options }) {
  const library = await loadLibrary()
  const { client, transport, said, tools } = await negotiate(library, { env, ...options })
  const { secrets } = options
  const link = {
    tools, isLegacy: client.getProtocolEra() === 'legacy', isOpen: true, onClosed: () => {}, get pid() { return transport.pid ?? null },
    async call(name, args, { signal, timeoutMs = CALL_MS } = {}) {
      // 官方库会在事情办完后核对返回的格式，对不上就报错。事已经办了，不能说没做成，所以去掉格式不核对
      const { outputSchema: _unchecked, ...toolDefinition } = tools.find((tool) => tool.name === name)
      try {
        return await client.callTool({ name, arguments: args }, { signal, toolDefinition, timeout: timeoutMs, maxTotalTimeout: MAX_CALL_MS, resetTimeoutOnProgress: true, onprogress: () => {} })
      } catch (error) { throw explain(error, link.isOpen ? { text: '' } : said, secrets) }
    },
    async close() {
      link.isOpen = false
      await shut(client, transport)
    },
  }
  client.onclose = () => { if (link.isOpen) { link.isOpen = false; link.onClosed() } }
  return link
}
