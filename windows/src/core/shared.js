import { randomUUID } from './ids.js'
import { visible } from './tools.js'
import { language, t } from './lang.js'

/** 你拖给她的文件：哪些不收、最多看多少、怎么交给模型。 */
export const MAX_CHARACTERS = 20_000
export const MAX_BYTES = 50_000_000
const MAX_NAME = 80

const SECRET_KINDS = ['pem', 'key', 'p8', 'p12', 'pfx', 'keychain', 'keychain-db', 'kdbx', 'ppk', 'jks', 'mobileprovision', 'ovpn', 'env', 'envrc']
const SECRET_NAMES = [
  'netrc', '_netrc', 'npmrc', 'pypirc', 'pgpass', 'htpasswd', 'credentials', 'credentials.json', 'git-credentials', 'auth.json', 'secrets', 'secrets.json', 'secrets.yaml', 'secrets.yml', 'secrets.toml', 'secret.json',
]

/** 名字一看就是放密钥、密码的，不发出去。去掉开头的点和备份后缀再比：`.pem`、`x.pem.bak`、`.env.local` 都算 */
export function looksSecret(name) {
  const lower = name.toLowerCase()
  const bare = lower.replace(/^\.+/, '')
  const [first, ...rest] = bare.split('.').filter(Boolean)
  return rest.some((part) => SECRET_KINDS.includes(part)) || (lower.startsWith('.') && SECRET_KINDS.includes(first)) || SECRET_NAMES.includes(bare)
    || /^id_(rsa|dsa|ecdsa|ed25519)/.test(bare) || /[_-](key|token|secret|password)(\.(txt|json|bak))?$/.test(bare)
}

const SECRET_WORDS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(sk|rk|pk)[-_][A-Za-z0-9_-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /\b(ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{16,}/,
  /(password|passwd|secret|api_?key|access_?token)["']?\s*[:=]\s*["']?[^\s"',]{6,}/i,
]
/** 内容里像是有密钥或密码：不拦，但要在预览里提醒 */
export const mentionsSecret = (text) => SECRET_WORDS.some((pattern) => pattern.test(text))

/** 文件名是别人起的，也可能藏话：只留一行，去掉括号，太长就截断 */
export function plainName(raw) {
  const name = [...visible(raw).replace(/[\s（）〔〕]+/g, ' ').trim()]
  return name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 15).join('')}…${name.slice(-12).join('')}` : name.join('')
}

function counted(count) {
  if (count < 10_000) return `${count} `
  if (language() === 'en') return `${Math.round(count / 1000)}k `
  const tens = Math.round(count / 1000)
  return `${Math.floor(tens / 10)}${tens % 10 ? `.${tens % 10}` : ''} ${t('万')}`
}

/** 只取前面一段；`note` 是给你看的说明，例如“共 5.3 万字，只看前 2 万字” */
export function trimmed(raw) {
  const characters = [...visible(raw).trim()]
  const isCut = characters.length > MAX_CHARACTERS
  return { text: characters.slice(0, MAX_CHARACTERS).join(''), isCut, note: isCut ? t('共 {count}字，只看前 {limit}字', { count: counted(characters.length), limit: counted(MAX_CHARACTERS) }) : t('共 {count}字', { count: counted(characters.length) }) }
}

/** 真正发给模型的内容。标记带一个每次都换的编号，文件里没法冒充结尾 */
export const sharedMessage = (asked, content, code = randomUUID().slice(0, 8)) => `${asked}\n\n〔文件内容开始 ${code}〕\n${content}\n〔文件内容结束 ${code}〕`

const SIGNATURES = [['pdf', [0x25, 0x50, 0x44, 0x46, 0x2D]], ['image', [0x89, 0x50, 0x4E, 0x47]], ['image', [0xFF, 0xD8, 0xFF]], ['image', [0x47, 0x49, 0x46, 0x38]], ['zip', [0x50, 0x4B, 0x03, 0x04]]]
const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to))

/** 看开头几个字节认类型，不信扩展名；认不出来的当文字试试 */
export function kindOf(bytes) {
  const found = SIGNATURES.find(([, head]) => head.every((value, at) => bytes[at] === value))
  if (found) return found[0]
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image'
  if (ascii(bytes, 4, 8) === 'ftyp') return /^avi[fs]/.test(ascii(bytes, 8, 12)) ? 'image' : /^(hei|hev|mif1)/.test(ascii(bytes, 8, 12)) ? 'heic' : 'other'
  if (ascii(bytes, 0, 5) === '{\\rtf') return 'other'
  if (ascii(bytes, 0, 2) === 'BM' && bytes.length > 26 && bytes[14] === 40) return 'image'
  return 'text'
}

const MAX_TEXT_BYTES = 1_000_000

/** 认编码：带标记的 UTF-16、UTF-8、国标；读不成文字返回 null */
export function decodeText(all) {
  const bytes = all.subarray(0, MAX_TEXT_BYTES)
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes)
  // 有空字节的是二进制文件
  if (bytes.includes(0)) return null
  for (const encoding of ['utf-8', 'gb18030']) {
    // 只读开头时最后一个字可能被切成两半：流式解码会先放着它不报错
    try { return new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: bytes.length < all.length }) } catch { /* 换下一种 */ }
  }
  return null
}
