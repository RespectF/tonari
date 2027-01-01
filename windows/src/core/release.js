/** 新版本从哪里来：只认自己仓库发布的安装包 */
export const LATEST = 'https://api.github.com/repos/RespectF/tonari/releases/latest'
const DOWNLOADS = 'https://github.com/RespectF/tonari/releases/download/'
const MOST_BYTES = 500e6

const parts = (version) => (/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) ? version.split('.').map(Number) : null)

/** 哪个版本新；看不懂的都不算新 */
export function isNewer(next, now) {
  const [a, b] = [parts(next), parts(now)]
  if (!a || !b) return false
  const at = a.findIndex((number, index) => number !== b[index])
  return at !== -1 && a[at] > b[at]
}

/** 从 GitHub 的回答里取出安装包。缺了校验码、地址不对、大小离谱，都当没有 */
export function readRelease(raw) {
  const version = String(raw?.tag_name ?? '').replace(/^v/, '')
  if (!parts(version) || raw.draft || raw.prerelease || !Array.isArray(raw.assets)) return null
  const file = raw.assets.find((asset) => asset?.name === `Linzhuo-${version}-windows-setup.exe`)
  const hash = /^sha256:([0-9a-f]{64})$/.exec(file?.digest ?? '')?.[1]
  const isRight = hash && Number.isInteger(file.size) && file.size > 0 && file.size <= MOST_BYTES && String(file.browser_download_url).startsWith(DOWNLOADS)
  return isRight ? { version, url: file.browser_download_url, size: file.size, hash } : null
}
