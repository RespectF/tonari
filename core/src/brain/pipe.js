import { randomUUID } from 'node:crypto'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { lineReader } from './api.js'
import { readRequest, respond } from './mcp.js'

const MAX_LINE = 1_000_000
/** 转接脚本，由 Claude Code 启动 */
const relay = fileURLToPath(new URL('./relay.cjs', import.meta.url))

/** 桌宠和 Claude Code 聊天进程之间的本机通道，不开网络端口。连上后第一行要对得上口令。 */
export class ToolPipe {
  /** `host` 提供 `ticket`、`definitions` 和 `call(名字, 参数, ticket)` */
  constructor({ host, log }) {
    const name = `linzhuo-${randomUUID()}`
    Object.assign(this, { host, log, token: randomUUID(), address: process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`), isOpen: false })
  }

  open() {
    this.server = net.createServer((socket) => this.#serve(socket))
    return new Promise((resolve) => {
      this.server.on('error', (error) => { this.isOpen = false; this.log(`工具通道出错：${error.message}`); resolve(false) })
      this.server.listen(this.address, () => { this.isOpen = true; resolve(true) })
    })
  }

  /** 交给 Claude Code 的启动方式；通道没开就是 null，只聊天 */
  get command() {
    // Windows 版没有单独的 Node，用桌宠自己的程序当 Node；Mac 版跑在 Node 里，那个开关不起作用
    return this.isOpen ? { command: process.execPath, args: [relay, this.address], env: { ELECTRON_RUN_AS_NODE: '1', LINZHUO_TOKEN: this.token } } : null
  }

  /** 一条连接里逐条处理：有卡片在等你点时，后面的先排队 */
  #serve(socket) {
    const { ticket } = this.host
    const read = lineReader()
    let isKnown = false
    let pending = 0
    let work = Promise.resolve()
    socket.on('error', () => {})
    socket.on('data', (chunk) => {
      pending += chunk.length
      const lines = read(chunk)
      if (lines.length) pending = 0
      if (pending > MAX_LINE) { socket.destroy(); return }
      for (const line of lines) {
        if (!isKnown) {
          if (line !== this.token) { socket.destroy(); return }
          isKnown = true
        } else work = work.then(() => this.#answer(socket, line, ticket))
      }
    })
  }

  async #answer(socket, line, ticket) {
    const request = readRequest(line)
    if (!request || socket.destroyed) return
    const reply = await respond(request, { definitions: this.host.definitions, call: (name, args) => this.host.call(name, args, ticket) })
    if (!socket.destroyed) socket.write(reply)
  }

  close() {
    this.isOpen = false
    this.server?.close()
  }
}
