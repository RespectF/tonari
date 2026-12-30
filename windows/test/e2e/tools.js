import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const shots = path.join(here, '..', '..', 'dist', 'shots')
fs.mkdirSync(shots, { recursive: true })

const powershell = (script, ...values) => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, script), ...values], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 60_000 })
export const mouse = (...steps) => powershell('mouse.ps1', JSON.stringify(steps))
export const screenshot = (name) => powershell('screen.ps1', path.join(shots, `${name}.png`))
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function until(what, check, { timeout = 15_000 } = {}) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = await check()
    if (last) return last
    await pause(100)
  }
  throw new Error(`等不到：${what}（最后得到 ${JSON.stringify(last)}）`)
}

/** 逐步执行并记录；一步失败不影响看后面的，最后统一算账 */
export function runner() {
  const failures = []
  return {
    async step(name, work) {
      const began = Date.now()
      try { await work(); console.log(`通过  ${name}（${Date.now() - began} 毫秒）`) } catch (error) {
        failures.push(name)
        console.log(`失败  ${name}：${error.stack}`)
        try { screenshot(`失败-${failures.length}`) } catch { /* 截不到就算了 */ }
      }
    },
    finish() {
      console.log(failures.length ? `\n${failures.length} 步没过：${failures.join('、')}` : '\n全部通过')
      process.exitCode = failures.length ? 1 : 0
    },
  }
}

async function readBody(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

/** 只在本机的假服务；`reply(收到的请求)` 返回要流式吐出的文本，一次两个字节地发，顺便检查汉字不会被切坏 */
export async function fakeServer(reply) {
  const seen = []
  const server = http.createServer(async (request, response) => {
    const body = await readBody(request)
    const entry = { path: request.url, headers: request.headers, body: body ? JSON.parse(body) : null }
    seen.push(entry)
    if (request.url.endsWith('/models')) { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ data: [{ id: 'fake-small' }, { id: 'fake-large' }] })); return }
    const { status = 200, stream, slow = false } = reply(entry)
    response.writeHead(status, { 'content-type': 'text/event-stream' })
    const bytes = Buffer.from(stream)
    for (let at = 0; at < bytes.length; at += slow ? 40 : 4096) {
      if (response.destroyed) return
      response.write(bytes.subarray(at, at + (slow ? 40 : 4096)))
      if (slow) await pause(60)
    }
    response.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { seen, base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

export const openAIStream = (text) => [...text].map((word) => `data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`).join('') + 'data: [DONE]\n\n'
