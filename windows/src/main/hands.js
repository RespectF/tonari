import fs from 'node:fs/promises'
import path from 'node:path'
import { canOpen, cleanApps, isSkippedFolder, matches, pickApp } from '../core/finder.js'
import { ToolError } from '../core/tools.js'

const [MAX_FOUND, SEARCH_MS, MAX_DEPTH, READERS] = [8, 8000, 12, 16]
const two = (value) => String(value).padStart(2, '0')
const stamp = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`

/** 一层一层往里找，到时间就停；快捷方式和指向别处的文件夹不跟进去 */
export async function searchFiles(wanted, roots, { limitMs = SEARCH_MS } = {}) {
  const deadline = Date.now() + limitMs
  const seen = new Set()
  const found = []
  let level = [...new Set(roots)]
  let isCut = false
  for (let depth = 0; level.length && depth <= MAX_DEPTH && !isCut; depth += 1) {
    const next = []
    const visit = async (folder) => {
      if (seen.has(folder)) return
      seen.add(folder)
      let items
      try { items = await fs.readdir(folder, { withFileTypes: true }) } catch { return }
      for (const item of items) {
        const full = path.join(folder, item.name)
        // 网盘里还没下载的文件也会被当成快捷方式，细看一眼才分得清
        const kind = item.isSymbolicLink() ? await fs.lstat(full).catch(() => item) : item
        if (kind.isDirectory() && !isSkippedFolder(item.name)) next.push(full)
        else if (kind.isFile() && matches(item.name, wanted)) found.push(full)
      }
    }
    for (let at = 0; at < level.length && !isCut; at += READERS) {
      await Promise.all(level.slice(at, at + READERS).map(visit))
      isCut = Date.now() > deadline
    }
    level = next
  }
  return { found, isCut }
}

/** 最近改过的排前面 */
async function newest(files) {
  const dated = await Promise.all(files.slice(0, 500).map(async (file) => {
    try { return { file, at: (await fs.stat(file)).mtime } } catch { return null }
  }))
  return dated.filter(Boolean).sort((a, b) => b.at - a.at).slice(0, MAX_FOUND)
}

/** 真正动手的地方，只有这几样。`shell` 是 Electron 的，`script` 跑自带的小脚本，`roots()` 是去哪些文件夹里找文件。 */
export class Hands {
  constructor({ shell, script, roots }) {
    Object.assign(this, { shell, script, roots, known: new Set() })
  }

  run({ name, input }, isCurrent = () => true) {
    const jobs = {
      open_app: () => this.#openApp(input.name, isCurrent), find_files: () => this.#findFiles(input.name), open_file: () => this.#openFile(input.path),
      open_website: () => this.shell.openExternal(input.url).then(() => '已在浏览器打开'), set_volume: () => this.#setVolume(input.percent),
    }
    if (!jobs[name]) throw new ToolError(`没有「${name}」这个工具`)
    return jobs[name]()
  }

  /** 列应用要一两秒，这期间被打断就不打开了 */
  async #openApp(name, isCurrent) {
    const app = pickApp(name, cleanApps(await this.script('apps.ps1')))
    if (!isCurrent()) throw new ToolError('聊天已中断')
    await this.script('apps.ps1', ['-Open', app.id])
    return `已打开「${app.name}」`
  }

  async #findFiles(name) {
    const { found, isCut } = await searchFiles(name, this.roots())
    const files = await newest(found)
    files.forEach(({ file }) => this.known.add(file))
    const note = isCut ? '\n（文件太多，没有全部找完）' : ''
    return files.length ? `${files.map(({ file, at }) => `${file}（改于 ${stamp(at)}）`).join('\n')}${note}` : `没找到文件名里带「${name}」的文件${note}`
  }

  /** 只能打开刚找到过的，模型不能凭空给位置。按真实文件判断类型，防止用替身伪装扩展名 */
  async #openFile(file) {
    if (!this.known.has(file)) throw new ToolError('只能打开刚才找到的文件，先用 find_files 找一下')
    const real = await fs.realpath(file).catch(() => { throw new ToolError('文件不在了，可能刚挪走') })
    if (!canOpen(real)) {
      this.shell.showItemInFolder(real)
      return '这种文件不适合直接打开，已在资源管理器里显示出来'
    }
    const problem = await this.shell.openPath(real)
    if (problem) throw new ToolError(`文件没打开：${problem}`)
    return '已打开'
  }

  async #setVolume(percent) {
    const { volume } = await this.script('volume.ps1', [percent])
    if (volume < 0) throw new ToolError('这台电脑没有接扬声器或耳机')
    return `音量已调到 ${volume}`
  }
}
