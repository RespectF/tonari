import { apiBase } from '../../../core/src/brain/api.js'
import { readJSON, writeJSON } from './files.js'

/** 密钥用 Windows 的账户加密保护（DPAPI）后存在本机。模型接口的按地址分开存，换了地址就取不到旧密钥；外接工具的按编号存。 */
export class KeyVault {
  constructor(file, safeStorage) {
    this.file = file
    this.safe = safeStorage
  }

  #origin(baseURL) { return apiBase(baseURL).origin }

  #open(slot) {
    const sealed = readJSON(this.file)?.[slot]
    if (!sealed) return ''
    try { return this.safe.decryptString(Buffer.from(sealed, 'base64')) } catch { return '' }
  }

  #seal(slot, text) {
    if (!this.safe.isEncryptionAvailable()) throw new Error('系统的加密服务用不了，密钥没有保存')
    writeJSON(this.file, { ...readJSON(this.file), [slot]: this.safe.encryptString(text).toString('base64') })
  }

  #forget(slot) {
    const { [slot]: _removed, ...rest } = readJSON(this.file) ?? {}
    writeJSON(this.file, rest)
  }

  read(baseURL) { return this.#open(this.#origin(baseURL)) }

  has(baseURL) {
    try { return Boolean(this.read(baseURL)) } catch { return false }
  }

  save(baseURL, key) { this.#seal(this.#origin(baseURL), key.trim()) }
  remove(baseURL) { this.#forget(this.#origin(baseURL)) }

  /** 外接工具的几个密钥放在一起：`{ 位置:名字 → 值 }` */
  readTools(id) {
    try { return JSON.parse(this.#open(`mcp:${id}`) || '{}') } catch { return {} }
  }

  saveTools(id, values) { if (Object.keys(values).length) this.#seal(`mcp:${id}`, JSON.stringify(values)); else this.removeTools(id) }
  removeTools(id) { this.#forget(`mcp:${id}`) }
}
