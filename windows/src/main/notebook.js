import fs from 'node:fs'
import path from 'node:path'
import { NOTES_FOLDER } from '../core/tools.js'

const TODO = '待办.txt'
const two = (value) => String(value).padStart(2, '0')

/** 标题变成文件名：去掉系统不让用的符号 */
const fileName = (title) => title.replace(/[<>:"/\\|?*\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).replace(/[. ]+$/, '') || '笔记'
const windowsLines = (text) => text.replace(/\r?\n/g, '\r\n')

/** 笔记和待办都是「文档」里的文本文件，你随时能自己打开改。只新建和追加，不改已有内容。 */
export class Notebook {
  /** `documents()` 返回「文档」文件夹的位置 */
  constructor(documents) { this.documents = documents }

  get folder() { return path.join(this.documents(), NOTES_FOLDER) }

  addNote(title, content, now) {
    fs.mkdirSync(this.folder, { recursive: true })
    const day = new Date(now)
    const base = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())} ${fileName(title)}`
    for (let copy = 1; copy < 100; copy += 1) {
      const name = `${base}${copy > 1 ? ` ${copy}` : ''}.txt`
      const file = path.join(this.folder, name)
      try {
        fs.writeFileSync(file, windowsLines(`${title}\n\n${content}\n`), { flag: 'wx' })
        return { name, path: file }
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
    throw new Error('同名的笔记太多了，换个标题')
  }

  addTodo(title, now) {
    fs.mkdirSync(this.folder, { recursive: true })
    const file = path.join(this.folder, TODO)
    const day = new Date(now)
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    // 你自己改过、最后一行没换行时，先补上
    fs.appendFileSync(file, `${old && !old.endsWith('\n') ? '\r\n' : ''}[ ] ${title.replace(/\s*\n\s*/g, ' ')}（${day.getMonth() + 1} 月 ${day.getDate()} 日记）\r\n`)
    return { name: TODO, path: file }
  }
}
