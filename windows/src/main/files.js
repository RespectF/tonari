import fs from 'node:fs'
import path from 'node:path'

/** 桌宠在本机的全部文件都在这一个目录里；插件脚本 `report.ps1` 用的是同一个位置。 */
export function makePaths(root) {
  const at = (...parts) => path.join(root, ...parts)
  return {
    root, config: at('config.json'), keys: at('keys.json'), memory: at('memory.json'), dayLog: at('day-log.json'), sessions: at('sessions'), log: at('linzhuo.log'),
    timers: at('timers.json'), followUps: at('follow-ups.json'), characters: at('characters'), servers: at('servers.json'), serverHome: at('server-home'), skills: at('skills'), skillList: at('skills.json'), tasks: at('tasks'), crib: at('crib'), updates: at('updates'), usage: at('usage.json'),
    chatHome: at('chat-home'), chatPlugins: at('chat-plugins'), history: (id) => at('people', id, 'chat-history.json'), diary: (id) => at('people', id, 'diary'),
  }
}

export function prepare(paths) {
  for (const folder of [paths.root, paths.sessions, paths.chatHome, paths.chatPlugins, paths.characters, paths.serverHome, paths.skills]) fs.mkdirSync(folder, { recursive: true })
}

/** 没有这个文件返回 undefined；读坏了改名留底，免得下次保存把它冲掉。程序自带的文件（`isOurs`）不改名 */
export function readJSON(file, log = () => {}, { isOurs = false } = {}) {
  if (!fs.existsSync(file)) return undefined
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (isOurs) { log(`${path.basename(file)} 读不出来：${error.message}`); return undefined }
    const backup = file.replace(/\.json$/, `.broken-${Date.now()}.json`)
    log(`${path.basename(file)} 读不出来（${error.message}），原文件改名为 ${path.basename(backup)}`)
    try { fs.renameSync(file, backup) } catch { /* 改名失败就留在原处 */ }
    return undefined
  }
}

/** 一张清单：手改坏的那几条先不要，原文件留个底，免得下次一存就没了 */
export function readList(file, tidy, log) {
  const rows = readJSON(file, log)
  if (!Array.isArray(rows)) return []
  const items = rows.map(tidy).filter(Boolean)
  if (items.length < rows.length) {
    log(`${path.basename(file)} 里有 ${rows.length - items.length} 条看不懂，没有用上`)
    try { fs.copyFileSync(file, file.replace(/\.json$/, '.partly.json')) } catch { /* 留不了底也照常用 */ }
  }
  return items
}

/** 先写临时文件、确认落盘，再替换；写到一半断电也不会坏 */
function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, text, { mode: 0o600, flush: true })
  fs.renameSync(temp, file)
}

export const writeJSON = (file, value) => writeText(file, JSON.stringify(value, null, 1))

const MAX_LOG = 256 * 1024

export function makeLog(file) {
  return (text) => {
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG) fs.renameSync(file, `${file}.old`)
      fs.appendFileSync(file, `${new Date().toISOString()} ${text}\n`)
    } catch { /* 日志写不进去不影响使用 */ }
  }
}

const DIARY_NAME = /^\d{4}-\d{2}-\d{2}\.md$/

/** 从旧到新 */
export function readDiary(folder) {
  if (!fs.existsSync(folder)) return []
  return fs.readdirSync(folder).filter((name) => DIARY_NAME.test(name)).sort()
    .map((name) => ({ day: name.slice(0, 10), text: fs.readFileSync(path.join(folder, name), 'utf8').trim() })).filter((entry) => entry.text)
}

export const saveDiary = (folder, entry) => writeText(path.join(folder, `${entry.day}.md`), `${entry.text}\n`)
