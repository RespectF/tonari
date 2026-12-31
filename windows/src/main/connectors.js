import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { t } from '../core/lang.js'
import { powershell } from './powershell.js'
import { findClaude, findCodex } from './programs.js'

const [NAME, MARKET] = ['desk-pet', 'opc-local']
const TIMEOUT_MS = 180_000
/** `connect.ps1` 的退出码 */
const [NOT_FOUND, UNREADABLE] = [3, 5]

const readText = (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }

function hasPlugin(folder) {
  try { return Object.hasOwn(JSON.parse(readText(path.join(folder, 'plugins', 'installed_plugins.json'))).plugins ?? {}, `${NAME}@${MARKET}`) } catch { return false }
}

const run = (script, values) => new Promise((resolve) => {
  execFile(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...values], { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, output, details) => {
    resolve({ code: error ? error.code ?? 1 : 0, said: `${output}\n${details}` })
  })
})

/** 出错时对方最后说的那句；系统的旧编码会把中文读成乱码，只挑读得懂的 */
const lastWords = (said) => said.split(/\r?\n/).map((line) => line.trim()).filter((line) => /[a-z]{3}/i.test(line) && !line.includes('\uFFFD')).at(-1)?.slice(0, 200) ?? ''

/** 一键接上编程助手。真正动手的是 `connect.ps1`，和你自己在 PowerShell 里运行的是同一个；你点了才会跑 */
export class Connectors {
  constructor({ script, home, env, log, launch = run }) { Object.assign(this, { script, home, env, log, launch }) }

  /** 要靠它自己的命令装插件的，先找到程序在哪 */
  #program(id) { return { claude: findClaude, codex: findCodex }[id]?.(this.env) ?? null }
  get #harness() { return this.env.DSH_HOME || path.join(this.home, '.dsh') }

  /** 装没装、接没接 */
  look() {
    return [
      { id: 'claude', name: 'Claude Code', isInstalled: this.#program('claude') !== null, isConnected: hasPlugin(this.env.CLAUDE_CONFIG_DIR || path.join(this.home, '.claude')) },
      // 装上的插件会在这里留一份，卸载时一起删掉
      { id: 'codex', name: 'Codex', isInstalled: this.#program('codex') !== null, isConnected: fs.existsSync(path.join(this.env.CODEX_HOME || path.join(this.home, '.codex'), 'plugins', 'cache', MARKET, NAME)) },
      { id: 'deepseek', name: 'DeepSeek Harness', isInstalled: fs.existsSync(this.#harness), isConnected: /^[^#\n]*id: desk-pet-status/m.test(readText(path.join(this.#harness, 'cordis.patch.yml'))) },
    ]
  }

  async join(id) {
    const app = this.look().find((item) => item.id === id)
    if (!app) throw new Error('没有这个编程助手')
    const { code, said } = await this.launch(this.script, [id, this.#program(id)].filter(Boolean))
    if (code === 0) return this.look()
    this.log(`${app.name} 没接上（${code}）：${said.trim().slice(-600)}`)
    if (code === NOT_FOUND) throw new Error(t('没找到 {name}，先装好、打开一次再来', { name: app.name }))
    if (code === UNREADABLE) throw new Error(t('{name} 的设置文件和预期不同，没敢动。照说明手动加一下吧', { name: app.name }))
    throw new Error(t('没接上：{reason}', { reason: lastWords(said) || t('原因写在日志里了') }))
  }
}
