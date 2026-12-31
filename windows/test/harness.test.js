import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-dsh-'))
process.env.DESKPET_HOME = home
const { apply } = await import('../../integrations/deepseek-harness/desk-pet-status.mjs')

/** 假的 Harness：记下插件要听的事件，退出时把登记过的收尾都跑一遍 */
function host() {
  const heard = {}
  const endings = []
  apply({ on: (name, handler) => { heard[name] = handler }, effect: (start) => { endings.push(start()) } })
  return { emit: (id, type, data, header = {}) => heard['session/event']({ header: { id, cwd: '/work/报价单', ...header } }, { type, data }), quit: () => endings.forEach((end) => end()) }
}
const stateOf = (id) => { const file = path.join(home, 'sessions', `dsh-${id}.json`); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null }

test('Harness：开始干活、停下来问、答完接着干、干完，都写成状态', () => {
  const { emit } = host()
  emit('a', 'turn/start')
  assert.deepEqual([stateOf('a').state, stateOf('a').project, stateOf('a').source], ['working', '报价单', 'deepseek-harness'])
  emit('a', 'tool/call', { name: 'ask_user_question', callId: 'q1' })
  assert.equal(stateOf('a').state, 'waiting')
  emit('a', 'tool/result', { message: { toolCallId: 'other' } })
  assert.equal(stateOf('a').state, 'waiting')
  // 新版把编号放进了 message 里，旧版直接放在外面，两种都认
  emit('a', 'tool/result', { message: { toolCallId: 'q1' } })
  assert.equal(stateOf('a').state, 'working')
  emit('a', 'tool/call', { name: 'ask_user_question', callId: 'q2' })
  emit('a', 'tool/result', { callId: 'q2' })
  assert.equal(stateOf('a').state, 'working')
  emit('a', 'approval/asked')
  assert.equal(stateOf('a').state, 'waiting')
  emit('a', 'turn/end')
  assert.equal(stateOf('a').state, 'done')
})

test('Harness 退出：没干完的状态清掉，干完的留着让你看到；子代理和怪编号不报', () => {
  const { emit, quit } = host()
  emit('busy', 'turn/start')
  emit('over', 'turn/start')
  emit('over', 'turn/end')
  emit('child', 'turn/start', {}, { origin: 'subagent' })
  emit('../evil', 'turn/start')
  quit()
  assert.deepEqual([stateOf('busy'), stateOf('over').state, stateOf('child')], [null, 'done', null])
  assert.ok(!fs.readdirSync(home).some((name) => name.includes('evil')))
})
