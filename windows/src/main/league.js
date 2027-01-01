import fs from 'node:fs/promises'
import https from 'node:https'
import path from 'node:path'
import { championId, installFolder, isMayhemGame, isMayhemQueue, ownChampion, readLock, stepOf } from '../core/league.js'

const HOST = '127.0.0.1'
const GAME_PORT = 2999
const TIMEOUT_MS = 2000
const MAX_BYTES = 4_000_000

/**
 * 只连本机、只读不写。LOL 的两个接口用的是它自己签的证书，Riot 的说明里写了可以不验；
 * 地址写死成 127.0.0.1，口令出不了这台电脑。没连上、没有这一项都返回 null
 */
export const askLocal = (port, address, { password, request = https.request } = {}) => new Promise((resolve) => {
  const headers = { accept: 'application/json', ...(password ? { authorization: `Basic ${Buffer.from(`riot:${password}`).toString('base64')}` } : {}) }
  const asking = request({ host: HOST, port, path: address, method: 'GET', headers, rejectUnauthorized: false, agent: false, signal: AbortSignal.timeout(TIMEOUT_MS) }, (response) => {
    const pieces = []
    let size = 0
    response.on('data', (piece) => { size += piece.length; if (size > MAX_BYTES) response.destroy(); else pieces.push(piece) })
    response.on('error', () => resolve(null))
    response.on('close', () => resolve(null))
    response.on('end', () => { try { resolve(response.statusCode === 200 ? JSON.parse(Buffer.concat(pieces).toString('utf8')) : null) } catch { resolve(null) } })
  })
  asking.on('error', () => resolve(null))
  asking.end()
})

const settingsFile = (env) => path.join(env.ProgramData ?? 'C:\\ProgramData', 'Riot Games', 'Metadata', 'league_of_legends.live', 'league_of_legends.live.product_settings.yaml')

/** 客户端开着没有、从哪个端口问。只看 Riot 自己的安装信息，不翻进程；国服装在别处，不去找 */
export async function findClient(env = process.env) {
  try {
    const folder = installFolder(await fs.readFile(settingsFile(env), 'utf8'))
    return folder ? readLock(await fs.readFile(path.join(folder, 'lockfile'), 'utf8')) : null
  } catch { return null }
}

/** 选人和对局时问客户端。模式一局只问一次；平时只问「到哪一步了」 */
export class LeagueClient {
  constructor({ find = findClient, ask = askLocal } = {}) { Object.assign(this, { find, ask, mode: null }) }

  /** 停了再开，可能已经是另一局了 */
  reset() { this.mode = null }

  /** 客户端没开返回 null；否则 `{ step, isMayhem, champion }` */
  async look() {
    const lock = await this.find()
    if (!lock) { this.reset(); return null }
    const get = (address) => this.ask(lock.port, address, { password: lock.password })
    const phase = await get('/lol-gameflow/v1/gameflow-phase')
    if (typeof phase !== 'string') { this.reset(); return null }
    const step = stepOf(phase)
    if (step === 'idle') { this.reset(); return { step, isMayhem: false, champion: null } }
    if (this.mode === null) { const session = await get('/lol-gameflow/v1/session'); if (session) this.mode = isMayhemQueue(session) }
    const isMayhem = this.mode === true
    return { step, isMayhem, champion: isMayhem && step === 'select' ? championId(await get('/lol-champ-select/v1/current-champion')) : null }
  }
}

/** 进游戏后问游戏自己。还在加载时没有回答，返回 null；`isMayhem` 为假就不再往下问 */
export async function lookAtGame(ask = askLocal) {
  const get = (name) => ask(GAME_PORT, `/liveclientdata/${name}`)
  const stats = await get('gamestats')
  if (typeof stats?.gameMode !== 'string') return null
  if (!isMayhemGame(stats)) return { isMayhem: false, champion: null }
  const me = await get('activeplayername')
  return { isMayhem: true, champion: ownChampion(await get('playerlist'), me) }
}
