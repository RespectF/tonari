import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { t } from '../core/lang.js'
import { MAX_BODY, isReadable, isScript, isSkillName, lesson, parseSkill } from '../core/skills.js'
import { ToolError, visible } from '../core/tools.js'
import { readList, writeJSON } from './files.js'

export const MAX_SKILLS = 50
const [MAX_FILES, MAX_FILE_BYTES, MAX_DEPTH, MAX_FOUND] = [60, 300_000, 4, 300]
const MAIN = 'SKILL.md'

const isText = (value) => typeof value === 'string' && value !== ''
const readText = (file) => (fs.statSync(file).size > MAX_FILE_BYTES ? null : fs.readFileSync(file, 'utf8'))

/** 文件夹里的全部文件（相对路径）。隐藏的和快捷链接不看，免得顺着链接读到别处 */
function filesIn(root, folder = '', depth = 0) {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).filter((item) => !item.name.startsWith('.') && item.name !== 'node_modules').flatMap((item) => {
    const name = folder ? `${folder}/${item.name}` : item.name
    if (item.isDirectory()) return depth < MAX_DEPTH ? filesIn(root, name, depth + 1) : []
    return item.isFile() ? [name] : []
  }).slice(0, 1000)
}

/** 只认真正的文件：是快捷链接的话，可能指着你别处的文件 */
const mainFile = (folder) => { try { return fs.readdirSync(folder, { withFileTypes: true }).find((item) => item.isFile() && item.name.toLowerCase() === 'skill.md')?.name ?? null } catch { return null } }

function tidyRecord(raw) {
  if (!/^[0-9a-f]{8}$/.test(raw?.id ?? '') || !isSkillName(raw.name)) return null
  return { id: raw.id, name: raw.name, summary: String(raw.summary ?? ''), on: raw.on === true, hasScripts: raw.hasScripts === true, files: (Array.isArray(raw.files) ? raw.files : []).filter(isText) }
}

/** 你教她的做法（skill）。加进来时复制一份说明文字，脚本不复制也不运行。 */
export class SkillShelf {
  /** `home` 是你的个人文件夹，从里面找 Claude Code、Codex 已有的 */
  constructor({ paths, home, env, log }) {
    Object.assign(this, { file: paths.skillList, folder: paths.skills, home, env, log, skills: readList(paths.skillList, tidyRecord, log) })
  }

  #save(skills) {
    writeJSON(this.file, skills)
    this.skills = skills
  }

  get active() { return this.skills.filter((skill) => skill.on) }

  #find(name) {
    const skill = this.skills.find((item) => item.name === name)
    if (!skill) throw new Error(t('没有这个做法，可能已经删掉了'))
    return skill
  }

  // —— 找现成的 ——

  get #places() {
    const { home, env } = this
    return [['Claude Code', env.CLAUDE_CONFIG_DIR || path.join(home, '.claude')], ['Codex', env.CODEX_HOME || path.join(home, '.codex')], ['Codex', path.join(home, '.agents')]].map(([from, root]) => [from, path.join(root, 'skills')])
  }

  /** 只读每个文件夹里的 SKILL.md */
  #found() {
    const known = new Set()
    return this.#places.flatMap(([from, root]) => {
      let names = []
      try { names = fs.readdirSync(root).filter((name) => !name.startsWith('.')).slice(0, MAX_FOUND) } catch { return [] }
      return names.map((name) => ({ from, folder: path.join(root, name) }))
    }).flatMap(({ from, folder }) => {
      const skill = this.#peek(folder)
      if (!skill || known.has(skill.name)) return []
      known.add(skill.name)
      return [{ ...skill, from, folder }]
    })
  }

  #peek(folder) {
    const main = mainFile(folder)
    try { return main && parseSkill(readText(path.join(folder, main)) ?? '', path.basename(folder)) } catch (error) { this.log(`${path.basename(folder)} 读不出来：${error.message}`); return null }
  }

  candidates() {
    const taught = this.skills.map((skill) => skill.name)
    return this.#found().map(({ name, summary, from, folder }) => ({ name, summary: summary.slice(0, 200), from, hasScripts: hasScripts(folder), isKnown: taught.includes(name) }))
  }

  // —— 教、改、忘 ——

  addFound(names) {
    const wanted = this.#found().filter((skill) => (Array.isArray(names) ? names : []).includes(skill.name))
    wanted.forEach(({ folder }) => this.addFolder(folder))
    return wanted.length
  }

  /** 把一个文件夹里的说明复制过来；同名的换成新的 */
  addFolder(source) {
    const main = mainFile(source)
    if (!main) throw new Error(t('这个文件夹里没有 SKILL.md，换一个'))
    const skill = parseSkill(readText(path.join(source, main)) ?? '', path.basename(source))
    if (!skill) throw new Error(t('这份 SKILL.md 读不出来，看看里面有没有内容'))
    const old = this.skills.find((item) => item.name === skill.name)
    if (!old && this.skills.length >= MAX_SKILLS) throw new Error(t('最多教 {count} 样，先删掉不用的', { count: MAX_SKILLS }))
    const all = filesIn(source)
    const id = randomUUID().slice(0, 8)
    const files = this.#copy(source, id, all.filter((name) => name !== main && isReadable(name)).slice(0, MAX_FILES))
    fs.copyFileSync(path.join(source, main), path.join(this.folder, id, MAIN))
    this.#save([...this.skills.filter((item) => item !== old), { id, name: skill.name, summary: skill.summary, on: true, hasScripts: all.some(isScript), files }])
    if (old) this.#discard(old)
    return skill.name
  }

  #copy(source, id, names) {
    const target = path.join(this.folder, id)
    fs.mkdirSync(target, { recursive: true })
    return names.filter((name) => {
      const [from, to] = [path.join(source, name), path.join(target, name)]
      if (fs.statSync(from).size > MAX_FILE_BYTES) return false
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(from, to)
      return true
    })
  }

  #discard({ id }) { fs.rmSync(path.join(this.folder, id), { recursive: true, force: true }) }

  change(name, { on }) {
    this.#find(name)
    this.#save(this.skills.map((skill) => (skill.name === name ? { ...skill, on: on === true } : skill)))
  }

  remove(name) {
    const skill = this.#find(name)
    this.#save(this.skills.filter((item) => item !== skill))
    this.#discard(skill)
  }

  // —— 读 ——

  #open(skill, file) { return fs.readFileSync(path.join(this.folder, skill.id, ...file.split('/')), 'utf8') }

  body(name) { return parseSkill(this.#open(this.#find(name), MAIN), name)?.body ?? '' }

  /** 她翻做法：只能翻教过的、开着的，和当时复制过来的那几个文件 */
  read(name, file) {
    const skill = this.active.find((item) => item.name === name)
    if (!skill) throw new ToolError(`没学过「${name}」这个做法`)
    if (!file || file === MAIN) return lesson({ name, body: this.body(name), files: skill.files })
    if (!skill.files.includes(file)) throw new ToolError(`「${name}」里没有 ${file}，能翻的有：${skill.files.join('、') || '只有正文'}`)
    const text = visible(this.#open(skill, file))
    return text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}\n（后面还有，太长略去了）` : text
  }
}

const hasScripts = (folder) => { try { return filesIn(folder).some(isScript) } catch { return false } }
