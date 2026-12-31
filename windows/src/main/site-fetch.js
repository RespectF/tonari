import { Readable } from 'node:stream'

const NO_BODY = [204, 205, 304]
const flat = (headers) => Object.entries(headers).flatMap(([name, values]) => [values].flat().map((value) => [name, value]))

/**
 * 给网址类的外接工具用的 fetch，走系统的代理和证书。Electron 自带的遇到跳转只会报错，接不上 `/mcp` 跳到 `/mcp/` 这种常见的服务。
 * 这里只跟着跳到同一个网站、而且不改请求方式的；跳去别处的不跟，免得密钥和要查的内容被带走，把那个回答原样交回去。
 */
export const siteFetch = (net) => (address, { method = 'GET', headers, body, signal } = {}) => new Promise((resolve, reject) => {
  const { href, origin } = new URL(address)
  if (signal?.aborted) { reject(signal.reason); return }
  const request = net.request({ url: href, method, redirect: 'manual', credentials: 'omit' })
  new Headers(headers).forEach((value, name) => request.setHeader(name, value))
  const stop = () => { request.abort(); reject(signal.reason) }
  signal?.addEventListener('abort', stop, { once: true })
  request.on('redirect', (status, _method, target) => {
    if ([307, 308].includes(status) && new URL(target).origin === origin) request.followRedirect()
    else resolve(new Response(null, { status, headers: { location: target } }))
  })
  request.on('response', (message) => {
    message.once('close', () => signal?.removeEventListener('abort', stop))
    resolve(new Response(NO_BODY.includes(message.statusCode) ? null : Readable.toWeb(message), { status: message.statusCode, headers: flat(message.headers) }))
  })
  request.on('error', reject)
  request.end(body ?? undefined)
})
