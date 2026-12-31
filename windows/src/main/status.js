import fs from 'node:fs'
import path from 'node:path'
import { isStale, parseStatus, settled } from '../core/work.js'

/** 读目录里所有会话状态；写坏的跳过，超过一天的顺手删掉 */
export function readStatuses(folder, nowSeconds) {
  let names
  try { names = fs.readdirSync(folder).filter((name) => /^[A-Za-z0-9_-]+\.json$/.test(name)) } catch { return [] }
  return names.flatMap((name) => {
    const file = path.join(folder, name)
    try {
      const status = parseStatus(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
      if (!status) return []
      if (!isStale(status, nowSeconds)) return [settled(status, nowSeconds)]
      fs.rmSync(file, { force: true })
    } catch { /* 正好在改写，下一轮再读 */ }
    return []
  })
}
