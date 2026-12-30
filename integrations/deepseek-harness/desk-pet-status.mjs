// DeepSeek Harness 插件：把会话状态写成一个小文件，供桌宠「邻桌」显示。
// 只写项目文件夹名、状态和时间，不碰对话内容。任何错误都吞掉，绝不影响 Harness 本身。
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

export const name = 'desk-pet-status'

const ASK_TOOL = 'ask_user_question'
const home = process.env.DESKPET_HOME || join(homedir(), 'Library/Application Support/DeskPet')
const sessions = join(home, 'sessions')
const host = /^[A-Za-z0-9.-]+$/.test(process.env.__CFBundleIdentifier ?? '') ? process.env.__CFBundleIdentifier : null

export function apply(ctx) {
  const startedAt = new Map()
  const waitingFor = new Map()

  const write = (session, state) => {
    const id = String(session?.header?.id ?? '')
    // 子代理跟着主会话走，不单独报
    if (!/^[A-Za-z0-9_-]+$/.test(id) || session.header.origin === 'subagent') return
    const now = Date.now() / 1000
    if (!startedAt.has(id)) startedAt.set(id, now)
    const temp = join(sessions, `.dsh-${id}.${process.pid}`)
    mkdirSync(sessions, { recursive: true, mode: 0o700 })
    writeFileSync(temp, JSON.stringify({
      session_id: `dsh-${id}`, state, source: 'deepseek-harness', updated_at: now, turn_started_at: startedAt.get(id),
      project: basename(session.header.cwd ?? '') || '未命名', host_app: host,
    }), { mode: 0o600 })
    renameSync(temp, join(sessions, `dsh-${id}.json`))
  }

  const quietly = (work) => (...args) => { try { work(...args) } catch { /* 显示不了状态没关系，别拖累正事 */ } }

  ctx.on('session/event', quietly((session, event) => {
    const id = session?.header?.id
    switch (event?.type) {
      case 'turn/start':
        startedAt.set(id, Date.now() / 1000)
        return write(session, 'working')
      case 'tool/call':
        if (event.data?.name !== ASK_TOOL) return waitingFor.has(id) ? undefined : write(session, 'working')
        waitingFor.set(id, event.data?.callId)
        return write(session, 'waiting')
      case 'tool/result':
        if (waitingFor.get(id) !== event.data?.callId) return undefined
        waitingFor.delete(id)
        return write(session, 'working')
      case 'approval/asked':
        return write(session, 'waiting')
      case 'approval/decided':
        return write(session, 'working')
      case 'turn/end':
        waitingFor.delete(id)
        return write(session, 'done')
      default:
        return undefined
    }
  }))

  ctx.on('dispose', quietly(() => { for (const id of startedAt.keys()) rmSync(join(sessions, `dsh-${id}.json`), { force: true }) }))
}
