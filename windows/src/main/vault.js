import { apiBase } from '../core/api.js'
import { readJSON, writeJSON } from './files.js'

/** 密钥用 Windows 的账户加密保护（DPAPI）后存在本机，按接口地址分开存，换了地址就取不到旧密钥。 */
export class KeyVault {
  constructor(file, safeStorage) {
    this.file = file
    this.safe = safeStorage
  }

  #origin(baseURL) { return apiBase(baseURL).origin }

  read(baseURL) {
    const sealed = readJSON(this.file)?.[this.#origin(baseURL)]
    if (!sealed) return ''
    try { return this.safe.decryptString(Buffer.from(sealed, 'base64')) } catch { return '' }
  }

  has(baseURL) {
    try { return Boolean(this.read(baseURL)) } catch { return false }
  }

  save(baseURL, key) {
    if (!this.safe.isEncryptionAvailable()) throw new Error('系统的加密服务用不了，密钥没有保存')
    writeJSON(this.file, { ...readJSON(this.file), [this.#origin(baseURL)]: this.safe.encryptString(key.trim()).toString('base64') })
  }

  remove(baseURL) {
    const { [this.#origin(baseURL)]: _removed, ...rest } = readJSON(this.file) ?? {}
    writeJSON(this.file, rest)
  }
}
