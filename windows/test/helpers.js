import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PetController } from '../src/main/controller.js'
import { makePaths, prepare, writeJSON } from '../src/main/files.js'
import { Notebook } from '../src/main/notebook.js'
import { HeroScout } from '../src/main/scout.js'

export const assets = fileURLToPath(new URL('../../app/Assets/Characters/', import.meta.url))
export const brain = { kind: 'api', model: 'fake', path: '', baseURL: 'http://127.0.0.1:1/v1' }
export const vault = { read: () => 'k', has: () => true }
export const pause = (ms = 5) => new Promise((resolve) => { setTimeout(resolve, ms) })
const chunk = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`

export function temporary() {
  const paths = makePaths(fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-test-')))
  prepare(paths)
  return paths
}

/** 能一段一段放行的假接口；`refuse` 让前几次请求直接报错 */
export function fakeAPI({ refuse = [] } = {}) {
  const calls = []
  const errors = [...refuse]
  const fetch = async (_url, { body }) => {
    const request = JSON.parse(body)
    const problem = errors.shift()
    if (problem) { calls.push(request); return { ok: false, status: problem.status, text: async () => problem.text } }
    let controls
    const stream = new ReadableStream({ start(controller) { controls = controller } })
    const push = (text) => controls.enqueue(new TextEncoder().encode(text))
    calls.push({
      ...request, say: (text) => push(chunk({ content: text })), finish: () => { push('data: [DONE]\n\n'); controls.close() },
      use: (name, args, id = 'call_1') => push(chunk({ tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] })),
    })
    return { ok: true, status: 200, body: stream }
  }
  return { fetch, calls }
}

const apis = []
/** 没人回答的问题也收个尾，不然测试要等到它自己超时 */
export async function finishAll() {
  await pause(20)
  for (const { calls } of apis.splice(0)) for (const call of calls) try { call.finish?.() } catch { /* 已经答完了 */ }
}

/** `config` 给 null 就是第一次打开，还没有设置文件 */
export function makePet(config = {}, { paths = temporary(), refuse, ...parts } = {}) {
  const logs = []
  const done = []
  const api = fakeAPI({ refuse })
  apis.push(api)
  if (config) writeJSON(paths.config, { changes: { claude: { brain } }, ...config })
  const documents = path.join(paths.root, '文档')
  const pet = new PetController({
    // 测试不去碰这台电脑上真的 LOL
    scout: new HeroScout({ client: { look: async () => null, reset() {} }, game: async () => null }),
    paths, assets, vault, fetch: api.fetch, idleSeconds: () => 0, log: (text) => logs.push(text), hands: { run: async (call) => { done.push(call); return '办好了' } }, notebook: new Notebook(() => documents),
    read: async ({ name }) => ({ label: name, scope: null, jpeg: null, text: `${name}的内容`, note: '共 5 字', warning: null }),
    capture: async (scope) => ({ label: '「记事本」窗口', scope, jpeg: 'QUJD', text: null, note: null, warning: null }), ...parts,
  })
  pet.host.pauseMs = 0
  return { pet, api, paths, logs, done, documents }
}
