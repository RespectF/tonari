import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { CHARACTER_IDS } from '../src/core/config.js'
import { dayLabel } from '../src/core/days.js'
import { festivalOn } from '../src/core/festival.js'
import { shownText } from '../src/core/label.js'
import { LANGUAGE_IDS, language, pickLanguage, roomy, setLanguage, speakRule, t } from '../src/core/lang.js'
import { COMMON } from '../src/core/lines.js'
import { isApology } from '../src/core/temper.js'
import { Languages } from '../src/main/languages.js'
import { assets, makePet, pause } from './helpers.js'

const source = fileURLToPath(new URL('../src/', import.meta.url))
const core = fileURLToPath(new URL('../../core/src/', import.meta.url))
const folder = path.join(assets, '..', 'Languages')
const others = LANGUAGE_IDS.filter((id) => id !== 'zh-Hans')
const readTable = (id) => JSON.parse(fs.readFileSync(path.join(folder, `${id}.json`), 'utf8'))
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort().join(' ')
const files = (root, ending) => fs.readdirSync(root, { recursive: true }).filter((name) => name.endsWith(ending)).map((name) => path.join(root, name))

afterEach(() => setLanguage('zh-Hans'))

const sources = () => [source, core].flatMap((root) => files(root, '.js'))

/** 源码里所有 `t('…')`、`msg('…')`，加上那张公用台词表；两端共用的核心也算 */
function windowsKeys() {
  const found = sources().flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/(?<![\w.$])(?:t|msg)\('((?:[^'\\]|\\.)*)'/g)].map(([, text]) => text.replace(/\\n/g, '\n').replace(/\\'/g, "'")))
  return new Set([...found, ...Object.values(COMMON).flat()])
}
function macKeys() {
  const found = files(path.join(assets, '..', '..', 'Sources'), '.swift').flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/\bL\("((?:[^"\\]|\\.)*)"/g)])
  return new Set(found.map(([, text]) => text.replace(/\\n/g, '\n').replace(/\\"/g, '"')))
}

test('要翻译的原文都直接写在 t() 里，不拼接', () => {
  for (const file of sources().filter((name) => !name.endsWith('lang.js'))) {
    const text = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(text, /(?<![\w.$])t\(`/, `${file} 里有拼出来的原文`)
  }
})

test('三张翻译表：Mac 和 Windows 用到的都有，没有用不上的，要填的内容一样', () => {
  const keys = new Set([...windowsKeys(), ...macKeys()])
  assert.ok(keys.size > 400, `只找到 ${keys.size} 句`)
  for (const id of others) {
    const table = readTable(id)
    assert.deepEqual([...keys].filter((key) => !table[key]?.trim()), [], `${id} 漏翻了`)
    assert.deepEqual(Object.keys(table).filter((key) => !keys.has(key)), [], `${id} 里有用不上的`)
    for (const [key, text] of Object.entries(table)) assert.equal(placeholders(text), placeholders(key), `${id}：${key} → ${text}`)
  }
})

test('翻好的英文里没有汉字，日文、繁体里没有简体字', () => {
  const simplified = /[这为们说过给还开关记让选没话机图应试错谁请样种务动时间会对话设]/
  for (const [key, text] of Object.entries(readTable('en'))) assert.doesNotMatch(text.replace(/語言|言語/g, ''), /[\u4E00-\u9FFF]/, `${key} → ${text}`)
  for (const [key, text] of Object.entries(readTable('zh-Hant'))) assert.doesNotMatch(text, /[这为们说过给还开关记让选没话机图应试错谁请样种务动时间会对设]/, `${key} → ${text}`)
  for (const [key, text] of Object.entries(readTable('ja'))) assert.doesNotMatch(text, new RegExp(simplified.source.replace(/[没机图应会对]/g, '')), `${key} → ${text}`)
})

test('自带的三个角色，每种语言都有完整的名字、设定和台词', () => {
  for (const id of CHARACTER_IDS) {
    const base = JSON.parse(fs.readFileSync(path.join(assets, id, 'character.json'), 'utf8'))
    for (const tongue of others) {
      const local = JSON.parse(fs.readFileSync(path.join(assets, id, `${tongue}.json`), 'utf8'))
      assert.deepEqual(Object.keys(local).sort(), ['lines', 'look', 'name', 'outfits', 'persona', 'tagline'], `${id} ${tongue}`)
      assert.deepEqual([Object.keys(local.lines), Object.keys(local.outfits)], [Object.keys(base.lines), Object.keys(base.outfits)], `${id} ${tongue}`)
      for (const [key, list] of Object.entries(local.lines)) {
        assert.ok(list.length > 0 && list.every((line) => line.trim()), `${id} ${tongue} ${key}`)
        assert.deepEqual([...new Set(list.map(placeholders))], [...new Set(base.lines[key].map(placeholders))], `${id} ${tongue} ${key}`)
      }
    }
  }
})

test('跟随系统：按顺序找会说的，繁简分得清，都不会就用英语', () => {
  const cases = [[['zh-CN'], 'zh-Hans'], [['zh-TW'], 'zh-Hant'], [['zh-Hant-HK'], 'zh-Hant'], [['zh-Hans-HK'], 'zh-Hans'], [['fr-FR', 'ja-JP', 'en-US'], 'ja'], [['de-DE'], 'en'], [[], 'en']]
  for (const [preferred, expected] of cases) assert.equal(pickLanguage('auto', preferred), expected, String(preferred))
  assert.equal(pickLanguage('ja', ['zh-CN']), 'ja')
  assert.equal(pickLanguage('klingon', ['zh-CN']), 'zh-Hans')
})

test('没翻到的用原文；填进去的内容带花括号也不会再被替换', () => {
  setLanguage('en', { '退出{name}': 'Quit {name}' })
  assert.equal(t('退出{name}', { name: '{name}' }), 'Quit {name}')
  assert.equal(t('没有这一句'), '没有这一句')
  assert.deepEqual([roomy(100), dayLabel(new Date(2027, 0, 8), { hasWeekday: true })], [250, 'Fri, Jan 8'])
  assert.equal(speakRule('zh-Hans'), null)
  assert.match(speakRule('ja'), /用日语说话/)
})

test('文字表缺了、坏了都照样能用，自带的文件不改名', () => {
  const { paths } = makePet()
  const logs = []
  const mine = path.join(paths.root, 'Languages')
  fs.mkdirSync(mine)
  fs.writeFileSync(path.join(mine, 'ja.json'), '{坏了')
  const languages = new Languages({ folder: mine, preferred: () => ['en-US'], log: (text) => logs.push(text) })
  assert.equal(languages.use('auto'), 'en')
  assert.equal(languages.use('ja'), 'ja')
  assert.equal(t('聊天'), '聊天')
  assert.ok(logs.length >= 2 && fs.existsSync(path.join(mine, 'ja.json')))
})

test('换语言：角色、台词、提示词跟着换，你改过的名字和聊过的不动', async () => {
  const languages = new Languages({ folder })
  const { pet, api } = makePet({ language: 'zh-Hans' }, { languages })
  const events = []
  for (const name of ['language', 'people', 'bubble']) pet.on(name, () => events.push(name))
  assert.equal(pet.sheet.name, '小克')
  pet.update({ language: 'en' })
  assert.deepEqual([language(), pet.sheet.name, pet.config.language], ['en', 'Xiaoke', 'en'])
  assert.ok(events.includes('language') && events.includes('people') && events.includes('bubble'))
  const sending = pet.send('hi')
  await pause()
  assert.match(api.calls[0].messages[0].content, /用英语说话/)
  assert.match(api.calls[0].messages[0].content, /Xiaoke/)
  api.calls[0].finish()
  await sending
  pet.reshape('claude', { ...pet.config.changes.claude, name: '老克' })
  pet.update({ language: 'ja' })
  assert.deepEqual([pet.sheet.name, pet.people.presets.claude.name], ['老克', 'シャオクー'])
  pet.stop()
})

test('聊天记录里那行附件说明，显示时才换语言', () => {
  setLanguage('en', readTable('en'))
  const saved = '（看文件：预算.xlsx）\n帮我看看'
  assert.doesNotMatch(shownText(saved), /看文件/)
  assert.match(shownText(saved), /预算\.xlsx.*\n帮我看看/s)
})

test('10 月 1 日只给用简体中文的人过国庆，别的节大家都过', () => {
  const [nationalDay, christmas] = [new Date(2027, 9, 1), new Date(2026, 11, 25)]
  assert.deepEqual([festivalOn(nationalDay), festivalOn(christmas)], ['nationalDay', 'christmas'])
  setLanguage('zh-Hant')
  assert.deepEqual([festivalOn(nationalDay), festivalOn(christmas)], [null, 'christmas'])
})

test('哪种语言道歉她都听得懂', () => {
  for (const text of ['对不起嘛', '對不起啦', 'Sorry, my bad', 'I’m sorry!', 'ごめんね', '怒らないで〜']) assert.ok(isApology(text), text)
  assert.ok(!isApology('今天好累') && !isApology('what a day'))
})
