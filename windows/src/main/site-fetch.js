import { Readable } from 'node:stream'

const NO_BODY = [204, 205, 304]
const flat = (headers) => Object.entries(headers).flatMap(([name, values]) => [values].flat().map((value) => [name, value]))

/** 读到上限为止，免得对方发来一个没完没了的文件 */
export async function readBytes(response, limit) {
  const pieces = []
  let size = 0
  for await (const piece of response.body ?? []) {
    size += piece.byteLength
    if (size > limit) throw new RangeError('文件大得不对劲')
    pieces.push(piece)
  }
  return Buffer.concat(pieces)
}

/**
 * 给网址类的外接工具用的 fetch，走系统的代理和证书。Electron 自带的遇到跳转只会报错，接不上 `/mcp` 跳到 `/mcp/` 这种常见的服务。
 * 这里只跟着跳到同一个网站、而且不改请求方式的；跳去别处的不跟，免得密钥和要查的内容被带走，把那个回答原样交回去。
 */
export const siteFetch = (net) => (address, { method = 'GET', headers, body, signal } = {}) => new Promise((resolve, reject) => {
  const { href, origin } = new URL(address)
  if (signal?.aborted) { reject(signal.reason); return }
  const request = net.request({ url: href, method, redirect: 'manual', credentials: 'omit' })
  new Headers(headers).forEach((value, name) => request.setHeader(name, value))
  let coming = null
  const stop = () => { request.abort(); coming?.destroy(signal.reason); reject(signal.reason) }
  /** 在回调里抛的错没人接，会把整个程序带崩 */
  const answer = (make) => { try { resolve(make()) } catch (error) { request.abort(); reject(error) } }
  signal?.addEventListener('abort', stop, { once: true })
  request.on('redirect', (status, _method, target) => {
    if ([307, 308].includes(status) && URL.canParse(target) && new URL(target).origin === origin) request.followRedirect()
    else answer(() => new Response(null, { status, headers: { location: target } }))
  })
  request.on('response', (message) => {
    coming = message
    message.on('error', () => {})
    message.once('close', () => signal?.removeEventListener('abort', stop))
    const { statusCode: status, headers: got } = message
    if (NO_BODY.includes(status)) message.resume()
    answer(() => new Response(NO_BODY.includes(status) ? null : Readable.toWeb(message), { status, headers: flat(got) }))
  })
  request.on('error', reject)
  request.end(body ?? undefined)
})
