import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { t } from '../core/lang.js'
import { MAX_OPEN, checkInput, definitionOf, firstChoice, framed, headline, idFor, kept, mergeTools, publicNames, resultText, showInput, tidyTools } from '../core/outside.js'
import { isSafeAddress, shownCommand } from '../core/paste.js'
import { ToolError } from '../core/tools.js'
import { readList, writeJSON } from './files.js'
import { killAll, openLink } from './mcp-link.js'

const IDLE_MS = 600_000
/** 没连上的，过这么久才再试，免得一直重启一个坏了的程序 */
const RETRY_MS = 60_000
const [MAX_SERVERS, MAX_TOOLS, MAX_NAME] = [20, 200, 20]
const PLACES = ['env', 'header', 'query', 'arg']

/** 没连上。原因里可能有它说的话，要当成外面的内容 */
class NotConnected extends Error {}

const isText = (value) => typeof value === 'string' && value !== ''
const isHow = (how) => (isText(how?.url) ? isSafeAddress(how.url) && how.command === undefined : isText(how?.command) && Array.isArray(how.args) && how.args.every((part) => typeof part === 'string'))
const slot = ({ place, name }) => `${place}:${name}`
const withValues = (secrets, values) => secrets.map((item) => ({ ...item, value: values[slot(item)] ?? '' }))

/** 设置文件可能被手改过：不成样子的丢掉 */
function tidyServer(raw) {
  if (!isText(raw?.id) || !/^[a-z0-9]{1,20}$/.test(raw.id) || !isText(raw.name) || !isHow(raw.how)) return null
  const { id, name, how, on, isLegacy } = raw
  const secrets = (Array.isArray(raw.secrets) ? raw.secrets : []).filter((item) => isText(item?.name) && PLACES.includes(item.place)).map((item) => ({ name: item.name, place: item.place }))
  const tools = (Array.isArray(raw.tools) ? raw.tools : []).filter((tool) => isText(tool?.name) && typeof tool.print === 'string').map((tool) => ({
    name: tool.name, title: String(tool.title ?? tool.name), summary: String(tool.summary ?? ''), kind: tool.kind === 'look' ? 'look' : 'change', schema: tool.schema ?? {}, print: tool.print, on: tool.on === true, mode: tool.mode === 'always' ? 'always' : 'ask',
  }))
  return { id, name, how: how.url ? { url: how.url } : { command: how.command, args: how.args }, secrets, on: on === true, isLegacy: isLegacy === true, tools }
}

const hostOf = ({ url }) => new URL(url).hostname
/** 点头时是哪家服务、工具说明是哪一版。卡片上写不下，动手前拿它对 */
const markOf = ({ id, how }, { print }) => createHash('sha256').update(JSON.stringify([id, how, print])).digest('hex')
/** 常见的启动程序是哪个软件带的，没装时好告诉你装什么 */
const makerOf = (command) => ({ npx: 'Node.js', node: 'Node.js', uvx: 'uv', uv: 'uv', docker: 'Docker', python: 'Python', bunx: 'Bun' })[command.split(/[\\/]/).at(-1).replace(/\.(exe|cmd)$/i, '').toLowerCase()]

/** 连不上的原因，换成看得懂的话 */
export function describeTrouble({ trouble, message }, { how, secrets }) {
  if (trouble === 'missing') {
    const maker = makerOf(how.command)
    return maker ? t('没找到 {program}，它是 {maker} 带的，先装好 {maker} 再试', { program: how.command, maker }) : t('没找到「{program}」这个程序，看看位置对不对', { program: how.command })
  }
  if (trouble === 'locked') return secrets.some((item) => item.value) ? t('它不认这个密钥，检查一下') : t('它要登录才能用。网页登录这一版还接不了；有访问令牌的话，加进配置里再试')
  if (trouble === 'nothing') return t('这个网址上没有 MCP 服务，检查一下地址')
  if (trouble === 'unreachable' && how.url && /net::|fetch failed|redirect|ENOTFOUND|ECONN|ETIMEDOUT|certificate/i.test(message)) return t('连不上这个网址，检查一下网络和地址')
  if (trouble === 'asksMore') return t('它还要你补充信息，这一版还接不了')
  if (trouble === 'slow') return t('等太久没有回音，再试一次')
  if (trouble === 'refused') return t('它回了个错误：{reason}', { reason: String(message).slice(0, 240) })
  // 程序自己说的话往往很长，最后几行才是原因
  const reason = String(message ?? '').trim().split('\n').slice(-3).join('\n').slice(-240)
  return trouble === 'crashed' ? t('没启动起来，它说：{reason}', { reason }) : t('连不上：{reason}', { reason })
}

/** 你接的外面的工具（MCP）：记着有哪些、连接、调用。事件：change（她能用的变了）、state（连接情况变了） */
export class OutsideTools extends EventEmitter {
  constructor({ paths, vault, fetch, log, open = openLink }) {
    super()
    Object.assign(this, { file: paths.servers, folder: paths.serverHome, vault, fetch, log, open, servers: readList(paths.servers, tidyServer, log), live: new Map(), trying: null })
  }

  // —— 存 ——

  #save(servers) {
    writeJSON(this.file, servers)
    this.servers = servers
  }

  #find(id) {
    const server = this.servers.find((item) => item.id === id)
    if (!server) throw new Error(t('没有这个工具，可能已经删掉了'))
    return server
  }

  #edit(id, change) { this.#save(this.servers.map((server) => (server.id === id ? change(server) : server))) }

  // —— 给她用的 ——

  /** 开着、上次也连得上的 */
  get #usable() { return this.servers.filter((server) => server.on && !this.live.get(server.id)?.trouble) }

  definitions() { return this.#usable.flatMap((server) => [...publicNames(server.id, server.tools.filter((tool) => tool.on))].map(([name, tool]) => definitionOf(name, server.name, tool))) }

  /** 定时的事里能挑的，一样一行 */
  extras() {
    return this.#usable.flatMap((server) => [...publicNames(server.id, server.tools.filter((tool) => tool.on))].map(([name, tool]) => ({ name, label: `${server.name} · ${tool.title}`, detail: tool.summary.split('\n')[0].slice(0, 160), isAsking: tool.mode !== 'always', isChange: tool.kind === 'change' })))
  }

  /** 她要用一个外面的工具：该不该问、卡片写什么、怎么办。不是外面的工具返回 null */
  job(name, args, { hasOutsideContent }) {
    const server = this.servers.find((item) => item.on && name.startsWith(`${item.id}__`))
    const tool = server && publicNames(server.id, server.tools.filter((item) => item.on)).get(name)
    if (!tool) return null
    const input = checkInput(tool.schema, args)
    const detail = showInput(input)
    // 设过「以后都行」的，看过外面的内容后，会改东西的还是要问
    const isSettled = tool.mode === 'always' && !(tool.kind === 'change' && hasOutsideContent)
    const title = t('用「{server}」的「{tool}」', { server: server.name, tool: tool.title })
    const to = server.how.url ? t('会发给：{place}', { place: hostOf(server.how) }) : t('会交给：你电脑上的 {program}', { program: server.how.command.split(/[\\/]/).at(-1) })
    const question = { title, to: tool.title === tool.name ? to : `${to}（${tool.name}）`, detail, canAlways: tool.kind === 'look' }
    return {
      question: isSettled ? null : question, again: isSettled && tool.kind === 'change' ? question : null, mark: markOf(server, tool), activity: t('正在用「{server}」…', { server: server.name }), isOutside: true,
      // 答应的是卡片上那个；等你点的时候说明变了，就不算
      always: () => this.setTool(server.id, tool.name, { mode: 'always', print: tool.print }),
      run: (signal) => this.#use(server.id, tool, input, signal),
      trace: ({ plain, isError }) => ({ text: isError ? t('用「{server}」的「{tool}」，没成', { server: server.name, tool: tool.title }) : t('用了「{server}」的「{tool}」', { server: server.name, tool: tool.title }), sent: kept(detail), got: kept(plain) }),
    }
  }

  /** 等你点头、等它连上的这会儿，可能已经在设置里关了，也可能说明变了 */
  #ready(id, tool) {
    const server = this.#find(id)
    const now = server.on && server.tools.find((item) => item.name === tool.name && item.on)
    if (!now) throw new ToolError('对方刚把这个工具关了')
    if (now.print !== tool.print) throw new ToolError('这个工具的说明刚刚变了，重新来一遍，会再问对方')
    return server
  }

  /** `tool` 是你点头时看到的那个。返回 `{ text: 给模型看的, plain: 给你看的, isError }` */
  async #use(id, tool, input, signal) {
    const { name } = this.#ready(id, tool)
    for (let isAgain = false; ; isAgain = true) {
      let link
      try { link = await this.#connect(id) } catch (error) {
        if (!(error instanceof NotConnected)) throw error
        return { text: `${framed(name, error.message)}\n（没连上，这件事没办）`, plain: error.message, isError: true }
      }
      const server = this.#ready(id, tool)
      if (signal?.aborted) throw new ToolError('聊天已中断')
      this.#touch(id)
      try {
        const result = await link.call(tool.name, input, { signal })
        const plain = resultText(result)
        return { text: framed(server.name, plain), plain, isError: result.isError === true }
      } catch (error) {
        const isCut = signal?.aborted === true
        if (!isCut && !['refused', 'slow', 'asksMore'].includes(error.trouble)) this.#hangUp(id)
        // 它那边重启过，旧的会话不认了。这次还没办，重新连上再来
        if (!isCut && error.trouble === 'nothing' && !isAgain) continue
        const plain = isCut ? t('中途断了') : describeTrouble(error, { how: server.how, secrets: withValues(server.secrets, this.vault.readTools(id)) })
        return { text: `${framed(server.name, plain)}\n（办没办成不确定，要重试先问过对方）`, plain, isError: true }
      } finally { this.#touch(id) }
    }
  }

  // —— 连接 ——

  #touch(id) { const entry = this.live.get(id); if (entry) entry.usedAt = Date.now() }

  /** 已经连着就用现成的；同时来要的合用一次连接 */
  #connect(id) {
    const entry = this.live.get(id)
    if (entry?.link?.isOpen) return Promise.resolve(entry.link)
    if (entry?.opening) return entry.opening
    const next = { usedAt: Date.now(), link: null, trouble: null, stop: new AbortController() }
    next.opening = this.#reach(id, next)
    this.live.set(id, next)
    this.emit('state')
    return next.opening
  }

  async #reach(id, entry) {
    const server = this.#find(id)
    const secrets = withValues(server.secrets, this.vault.readTools(id))
    const isMine = () => this.live.get(id) === entry
    try {
      const link = await this.open({ how: server.how, secrets, isLegacy: server.isLegacy, folder: this.folder, fetch: this.fetch, signal: entry.stop.signal })
      // 等的时候被关掉、删掉了
      if (!isMine()) { link.close(); throw new ToolError('对方刚把这个工具关了') }
      Object.assign(entry, { link, opening: null, trouble: null, usedAt: Date.now() })
      link.onClosed = () => { if (isMine()) { this.live.delete(id); this.emit('state') } }
      this.#refresh(id, link)
      this.emit('state')
      return link
    } catch (error) {
      if (!isMine()) throw error
      const trouble = describeTrouble(error, { how: server.how, secrets })
      this.log(`外接工具 ${id} 没连上：${error.trouble ?? error.message}`)
      Object.assign(entry, { opening: null, trouble, triedAt: Date.now() })
      this.emit('state')
      this.emit('change')
      throw new NotConnected(trouble)
    }
  }

  /** 连上后对一遍清单：说明变了的，以前的「以后都行」不算数。偶尔给回空清单的，先不动，免得你挑好的全没了 */
  #refresh(id, link) {
    const server = this.#find(id)
    const fresh = tidyTools(link.tools.slice(0, MAX_TOOLS))
    const tools = fresh.length ? mergeTools(fresh, server.tools) : server.tools
    if (link.isLegacy === server.isLegacy && JSON.stringify(tools) === JSON.stringify(server.tools)) return
    const before = JSON.stringify(this.definitions())
    this.#edit(id, (old) => ({ ...old, tools, isLegacy: link.isLegacy }))
    if (JSON.stringify(this.definitions()) !== before) this.emit('change')
  }

  /** 打开聊天窗时先连好，用的时候不用等；没连上的过一会儿再试 */
  warm(now = Date.now()) {
    for (const { id, on, tools } of this.servers) {
      const entry = this.live.get(id)
      if (!on || !tools.some((tool) => tool.on) || entry?.opening || entry?.link?.isOpen || (entry?.trouble && now - entry.triedAt < RETRY_MS)) continue
      const wasDown = Boolean(entry?.trouble)
      this.#connect(id).then(() => { if (wasDown) this.emit('change') }, () => {})
    }
  }

  closeIfIdle(now) {
    for (const [id, entry] of this.live) if (entry.link?.isOpen && now - entry.usedAt > IDLE_MS) this.#hangUp(id)
    if (this.trying && now - this.trying.usedAt > IDLE_MS) this.drop()
  }

  #hangUp(id) {
    const entry = this.live.get(id)
    this.live.delete(id)
    entry?.stop.abort()
    entry?.link?.close()
  }

  /** 「动手帮忙」关了：都断开 */
  closeAll() {
    for (const id of [...this.live.keys()]) this.#hangUp(id)
    this.drop()
  }

  /** 退出桌宠：当场关掉，不留下程序 */
  quit() {
    this.closeAll()
    killAll()
  }

  // —— 接新的 ——

  /** 先连一次看看有哪些工具，还不算接上。返回给页面挑的清单 */
  async tryOut({ name, how, secrets }) {
    if (!isHow(how)) throw new Error(t('这行命令不完整，看看是不是少复制了'))
    if (this.servers.length >= MAX_SERVERS) throw new Error(t('最多接 {count} 个，先删掉不用的', { count: MAX_SERVERS }))
    this.drop()
    const mine = { stop: new AbortController(), link: null, usedAt: Date.now() }
    this.trying = mine
    const given = (Array.isArray(secrets) ? secrets : []).filter((item) => isText(item?.name) && PLACES.includes(item.place)).map((item) => ({ name: item.name, place: item.place, value: String(item.value ?? '').trim() }))
    let link
    try { link = await this.open({ how, secrets: given, folder: this.folder, fetch: this.fetch, signal: mine.stop.signal }) } catch (error) {
      if (this.trying === mine) this.trying = null
      throw mine.stop.signal.aborted ? new Error(t('先不连了')) : new Error(describeTrouble(error, { how, secrets: given }))
    }
    if (this.trying !== mine) { link.close(); throw new Error(t('先不连了')) }
    const tools = firstChoice(tidyTools(link.tools.slice(0, MAX_TOOLS)))
    if (!tools.length) { this.drop(); link.close(); throw new Error(t('连上了，可它一个工具都没有')) }
    const label = String(name ?? '').trim().slice(0, MAX_NAME) || t('外接工具')
    const room = Math.max(0, MAX_OPEN - this.openCount)
    const server = { id: idFor(label, this.servers.map((item) => item.id)), name: label, how, secrets: given.map(({ name: key, place }) => ({ name: key, place })), on: true, isLegacy: link.isLegacy, tools: tools.map((tool, at) => ({ ...tool, on: tool.on && tools.slice(0, at).filter((item) => item.on).length < room })) }
    Object.assign(mine, { link, server, values: Object.fromEntries(given.filter((item) => item.value).map((item) => [slot(item), item.value])) })
    return this.#shown(server)
  }

  /** 挑好了，正式接上。`choices` 是 `{ 工具名 → { on, mode } }` */
  keep(choices) {
    const { trying } = this
    if (!trying?.server) throw new Error(t('连接已经断了，再连一次'))
    const server = { ...trying.server, tools: this.#chosen(trying.server, choices) }
    this.#checkRoom([...this.servers, server])
    this.vault.saveTools(server.id, trying.values)
    this.#save([...this.servers, server])
    this.trying = null
    if (trying.link.isOpen) {
      const entry = { link: trying.link, opening: null, trouble: null, usedAt: Date.now(), stop: trying.stop }
      this.live.set(server.id, entry)
      trying.link.onClosed = () => { if (this.live.get(server.id) === entry) { this.live.delete(server.id); this.emit('state') } }
    }
    this.emit('change')
  }

  /** 不接了 */
  drop() {
    const { trying } = this
    this.trying = null
    trying?.stop.abort()
    trying?.link?.close()
  }

  // —— 改 ——

  #chosen(server, choices) {
    return server.tools.map((tool) => {
      const { on = tool.on, mode = tool.mode, print = tool.print } = (Object.hasOwn(choices ?? {}, tool.name) && choices[tool.name]) || {}
      // 挑的时候说明正好变了的，「以后都行」不算数
      return { ...tool, on: on === true, mode: mode === 'always' && print === tool.print ? 'always' : 'ask' }
    })
  }

  #checkRoom(servers) { if (countOpen(servers) > MAX_OPEN) throw new Error(t('一共最多开 {count} 个外接工具，先关掉几个', { count: MAX_OPEN })) }

  get openCount() { return countOpen(this.servers) }

  /** `changes` 可以有 on、tools */
  change(id, { on, tools: choices }) {
    const server = this.#find(id)
    const next = { ...server, on: typeof on === 'boolean' ? on : server.on, tools: this.#chosen(server, choices) }
    this.#checkRoom(this.servers.map((item) => (item.id === id ? next : item)))
    const before = JSON.stringify(this.definitions())
    this.#edit(id, () => next)
    if (!next.on) this.#hangUp(id)
    // 只改了问不问，她能用的没变，不用重开对话
    this.emit(JSON.stringify(this.definitions()) === before ? 'state' : 'change')
  }

  setTool(id, name, choice) { this.change(id, { tools: { [name]: choice } }) }

  remove(id) {
    this.#find(id)
    this.#hangUp(id)
    this.#save(this.servers.filter((server) => server.id !== id))
    this.vault.removeTools(id)
    this.emit('change')
  }

  /** 设置里点「再连一次」 */
  async retry(id) {
    this.#hangUp(id)
    await this.#connect(id)
    this.emit('change')
  }

  // —— 给页面看的 ——

  #shown({ id, name, how, secrets, on, tools }) {
    const entry = this.live.get(id)
    const state = !on ? 'off' : entry?.trouble ? 'down' : entry?.opening ? 'opening' : 'on'
    return {
      id, name, on, state, trouble: entry?.trouble ?? null, address: how.url ?? shownCommand(how), isLocal: !how.url, host: how.url ? hostOf(how) : null, secrets: secrets.map((item) => item.name),
      tools: tools.map(({ name: tool, title, summary, kind, on: isOn, mode, print }) => ({ name: tool, print, title, summary: headline(summary), kind, on: isOn, mode })),
    }
  }

  view() { return this.servers.map((server) => this.#shown(server)) }
}

const countOpen = (servers) => servers.filter((server) => server.on).reduce((total, server) => total + server.tools.filter((tool) => tool.on).length, 0)
