/** 从 LOL 在本机开的两个接口里，只挑「到哪一步了、什么模式、你用谁」这三样；别的看都不看。 */

/** 海克斯大乱斗的队列编号，来自 Riot 的 queues.json 和客户端资料；经典版（KIWI_JADE）海克斯不同，不算 */
const QUEUES = [2400, 2401, 2403, 2405, 2410, 3240, 3270]
const MODE = 'KIWI'
const PLAYING = ['GameStart', 'InProgress', 'Reconnect']

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** 装在哪：安装信息里的一行 `product_install_full_path: "C:/Riot Games/League of Legends"`。只认本机盘符 */
export function installFolder(settings) {
  const found = /^\s*product_install_full_path:\s*["']?([a-z]:[\\/][^"'\r\n]*?)["']?\s*$/im.exec(settings)?.[1]
  return found && !found.split(/[\\/]/).includes('..') ? found : null
}

/** 客户端每次启动写的 `名字:进程:端口:口令:https` */
export function readLock(text) {
  const [, , port, password, protocol] = text.trim().split(':')
  const isRight = /^\d{2,5}$/.test(port ?? '') && Number(port) < 65_536 && /^[\w-]{8,128}$/.test(password ?? '') && protocol === 'https'
  return isRight ? { port: Number(port), password } : null
}

/** 客户端现在的阶段：`select` 选人、`play` 对局，其余是 `idle` */
export const stepOf = (phase) => (phase === 'ChampSelect' ? 'select' : PLAYING.includes(phase) ? 'play' : 'idle')
export const isMayhemQueue = (session) => { const queue = session?.gameData?.queue; return isRecord(queue) && (QUEUES.includes(queue.id) || queue.gameMode === MODE) }
export const isMayhemGame = (stats) => stats?.gameMode === MODE
export const championId = (value) => (Number.isInteger(value) && value > 0 && value < 1e6 ? value : null)

const PREFIX = 'game_character_displayname_'
/** 名单里和你同名的那一行用的英雄，返回内部名（Ahri），和界面语言无关。认不准就不认 */
export function ownChampion(players, me) {
  if (!Array.isArray(players) || typeof me !== 'string' || !me) return null
  const mine = players.filter((player) => isRecord(player) && [player.riotId, player.summonerName].includes(me))
  const raw = mine.length === 1 ? mine[0].rawChampionName : null
  return typeof raw === 'string' && raw.startsWith(PREFIX) && /^\w{1,40}$/.test(raw.slice(PREFIX.length)) ? raw.slice(PREFIX.length).toLowerCase() : null
}
