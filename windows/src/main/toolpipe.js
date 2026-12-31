import { randomUUID } from 'node:crypto'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { lineReader } from '../core/api.js'
import { readRequest, respond } from '../core/mcp.js'

const MAX_LINE = 1_000_000

/** 桌宠和 Claude Code 聊天进程之间的本机通道，不开网络端口。连上后第一行要对得上口令。 */
export class ToolPipe {
  /** `relay` 是转接脚本的位置，由 `program`（桌宠自己的程序，当 Node 用）来跑 */
  constructor({ host, relay, program, log }) {
    const name = `linzhuo-${randomUUID()}`
    Object.assign(this, { host, relay, program, log, token: randomUUID(), address: process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`), isOpen: false })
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
    return this.isOpen ? { command: this.program, args: [this.relay, this.address], env: { ELECTRON_RUN_AS_NODE: '1', LINZHUO_TOKEN: this.token } } : null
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
