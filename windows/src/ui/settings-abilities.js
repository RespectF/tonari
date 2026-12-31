import { bar, call, foot, group, lead } from './form.js'
import { t } from './i18n.js'
import { el, icon } from './icons.js'
import { addPage } from './settings-outside.js'
import { show } from './settings.js'

let view = { page: 'list' }
let data = null

const back = (words, act) => el('button', { class: 'back', onclick: act }, icon('left'), words)
export const toList = () => back(t('本事'), () => go({ page: 'list' }))
export const risk = (words) => el('div', { class: 'risk' }, icon('hand'), el('span', {}, words))
const toggle = (isOn, label, act) => { const box = el('input', { type: 'checkbox', checked: isOn, 'aria-label': label, onchange: () => act(box.checked) }); return box }
const failed = (error) => show([toList(), el('p', { class: 'wrong' }, error.message)])

/** 换一页；`next` 是那一页要的东西 */
export async function go(next) {
  view = next
  document.getElementById('page').scrollTop = 0
  await draw().catch(failed)
}

async function draw() {
  const mine = view
  if (mine.page === 'list') data = await call('abilities:get')
  // 等的时候又点去了别处
  if (view !== mine || !document.querySelector('#nav [data-tab=abilities][aria-current]')) return
  PAGES[mine.page](mine)
}

/** 从左边点进来，或者换了语言 */
export function renderAbilities() { return draw().catch(failed) }
/** 连接情况变了：只有停在清单那一页才重画，免得正挑着的没了 */
export function abilitiesChanged() { if (view.page === 'list') renderAbilities() }
/** 点左边的「本事」总是回到清单；接到一半的不要了 */
export function leaveAbilities() {
  if (view.page === 'add' || view.isNew) call('abilities:drop').catch(() => {})
  view = { page: 'list' }
}

// —— 清单 ——

const statusOf = ({ state, trouble, tools, host }) => {
  if (state === 'down') return [trouble, 'bad']
  if (state === 'opening') return [t('正在连……'), '']
  return [`${t('开了 {count} 个工具', { count: tools.filter((tool) => tool.on).length })} · ${host ?? t('在这台电脑上运行')}`, '']
}

function serverRow(server, act) {
  const [words, tone] = statusOf(server)
  const light = { off: '', on: ' on', opening: ' busy', down: ' bad' }[server.state]
  return el('div', { class: 'line item' }, el('span', { class: `dot${light}` }), el('span', { class: 'text' }, el('b', {}, server.name), el('small', { class: tone, title: words }, words)),
    server.state === 'down' && el('button', { class: 'soft', onclick: act(() => call('abilities:retry', server.id).catch(() => {})) }, t('再连一次')),
    el('button', { class: 'soft', onclick: () => go({ page: 'server', server }) }, t('管理')), toggle(server.on, t('用{name}', { name: server.name }), act((on) => call('abilities:change', { id: server.id, on }))))
}

function skillRow(skill, act) {
  return el('div', { class: 'line item' }, el('span', { class: 'text' }, el('b', {}, skill.name, skill.hasScripts && el('span', { class: 'tag' }, t('脚本她跑不了'))), el('small', { title: skill.summary }, skill.summary)),
    el('button', { class: 'soft', onclick: () => go({ page: 'skill', skill }) }, t('看看')), toggle(skill.on, t('用{name}', { name: skill.name }), act((on) => call('skills:change', { name: skill.name, on }))))
}

function listPage() {
  const { servers, skills, openCount, maxOpen, words, canAct } = data
  const say = el('p', { class: 'wrong', role: 'status', hidden: true })
  const act = (work) => async (value) => {
    say.hidden = true
    try { await work(value) } catch (error) { await draw(); const now = document.querySelector('.wrong[role=status]'); now.textContent = error.message; now.hidden = false; return }
    await draw()
  }
  const isUsing = openCount > 0 || skills.some((skill) => skill.on)
  show([...lead(t('本事'), t('她自带开应用、定提醒这些小事。在这里接上外面的工具，或教她一套做法。几个角色共用。')),
    !canAct && el('div', { class: 'risk' }, icon('hand'), el('span', {}, t('「动手帮忙」关着，这一页的东西都停用了。')), el('button', { class: 'soft', onclick: act(() => call('settings:update', { tools: true })) }, t('打开'))),
    ...group(t('外接的工具（MCP）'), ...servers.map((server) => serverRow(server, act)), !servers.length && el('div', { class: 'line empty' }, t('还没接。查天气、看路况、记看板，有 MCP 的都能接')),
      el('div', { class: 'line' }, el('button', { class: 'soft', onclick: () => go({ page: 'add', text: '' }) }, t('接一个…')))),
    foot(t('默认每次用之前都会弹卡片问你。')),
    ...group(t('教过的做法（skill）'), ...skills.map((skill) => skillRow(skill, act)), !skills.length && el('div', { class: 'line empty' }, t('还没教。比如周报怎么写、行李怎么收')),
      el('div', { class: 'line adds' }, el('button', { class: 'soft', onclick: () => go({ page: 'shelf' }) }, t('从 Claude Code、Codex 里挑…')), el('button', { class: 'soft', onclick: act(() => call('skills:folder')) }, t('选一个文件夹…')))),
    foot(t('聊到相关的事她自己会翻，也可以在聊天里打 / 点名。只读说明，不运行里面的脚本。')), say,
    isUsing && foot(t('开着 {count} 个外接工具，最多 {max} 个。每句话会多带约 {words} 字的说明，用的是当前模型的额度。', { count: openCount, max: maxOpen, words: words.toLocaleString() }))].filter(Boolean))
}

// —— 一家工具 ——

const KINDS = { look: () => t('只查不改'), change: () => t('会改东西') }

function toolRow(tool, choice, onchange) {
  const mode = el('select', { 'aria-label': t('{name}要不要问', { name: tool.title }), onchange: () => onchange({ mode: mode.value }) }, el('option', { value: 'ask' }, t('每次问我')), el('option', { value: 'always' }, t('以后都行')))
  mode.value = choice.mode
  const hasTitle = tool.title !== tool.name
  return el('div', { class: `line tool${choice.on ? '' : ' off'}` },
    el('span', { class: 'text' }, el('b', {}, tool.title, el('span', { class: `tag ${tool.kind}` }, KINDS[tool.kind]())), el('small', {}, tool.summary, tool.summary && hasTitle ? ' · ' : '', hasTitle && el('code', {}, tool.name))),
    choice.on && mode, toggle(choice.on, t('开着{name}', { name: tool.title }), (on) => onchange({ on })))
}

/** 刚连上的在这里挑要开哪些，接好以后也在这里改。改完点按钮才算数 */
function serverPage({ server, isNew = false, text = '', choices = Object.fromEntries(server.tools.map(({ name, on, mode, print }) => [name, { on, mode, print }])) }) {
  const set = (name, change) => { view = { ...view, choices: { ...choices, [name]: { ...choices[name], ...change } } }; const { scrollTop } = document.getElementById('page'); serverPage(view); document.getElementById('page').scrollTop = scrollTop }
  const act = (work) => async () => { try { await work(); await go({ page: 'list' }) } catch (error) { tell(error.message, true) } }
  const cancel = async () => { await call('abilities:drop'); await go({ page: 'add', text }) }
  const { node, tell } = bar(el('button', { class: 'primary', onclick: act(() => (isNew ? call('abilities:keep', choices) : call('abilities:change', { id: server.id, tools: choices }))) }, isNew ? t('就这些') : t('保存')))
  const remove = act(async () => { if (confirm(t('断开并删除「{name}」？填过的密钥一起删掉。', { name: server.name }))) await call('abilities:remove', server.id) })
  const count = Object.values(choices).filter((choice) => choice.on).length
  show([isNew ? back(t('接一个工具'), cancel) : toList(), ...lead(server.name, isNew ? t('连上了。挑几样要给她用的，少开几样她选得更准，也更省额度。') : t('改完点保存，从下一句话开始生效。')),
    server.trouble && el('p', { class: 'wrong' }, server.trouble),
    ...group(t('它有 {total} 个工具，开了 {count} 个', { total: server.tools.length, count }), ...server.tools.map((tool) => toolRow(tool, choices[tool.name], (change) => set(tool.name, change)))),
    foot(t('「只查不改」是它自己标的，没标的都当会改东西。会改东西的就算设成「以后都行」，聊天里出现过文件、截图、教过的做法或外面带回来的内容时，还是会先问你。')),
    ...(isNew ? [] : [...group(t('怎么连的'), el('div', { class: 'line' }, el('span', { class: 'code' }, server.address))), foot(el('button', { class: 'soft danger', onclick: remove }, t('断开并删除')))])].filter(Boolean), node)
}

// —— 做法 ——

async function shelfPage() {
  const mine = view
  const found = await call('skills:find')
  if (view !== mine) return
  const picked = new Set()
  const add = el('button', { class: 'primary', disabled: true, onclick: async () => { try { await call('skills:teach', [...picked]); await go({ page: 'list' }) } catch (error) { tell(error.message, true) } } }, t('教给她'))
  const { node, tell } = bar(el('button', { class: 'soft', onclick: () => go({ page: 'list' }) }, t('算了')), add)
  const pick = (name) => (isOn) => {
    if (isOn) picked.add(name); else picked.delete(name)
    add.disabled = !picked.size
    add.textContent = picked.size ? t('教这 {count} 样', { count: picked.size }) : t('教给她')
  }
  const rows = found.map(({ name, summary, from, hasScripts, isKnown }) => {
    const box = toggle(isKnown, name, pick(name))
    box.disabled = isKnown
    return el('label', { class: 'line item' }, el('span', { class: 'text' }, el('b', {}, name, el('span', { class: 'tag' }, from), hasScripts && el('span', { class: 'tag change' }, t('脚本她跑不了'))), el('small', { title: summary }, isKnown ? t('已经教过了') : summary)), box)
  })
  show([toList(), ...lead(t('挑几样教给她'), t('会复制一份过来，原来的文件不动。以后那边改了，这边不会跟着变。')), ...group(null, ...(rows.length ? rows : [el('div', { class: 'line empty' }, t('没找到。Claude Code、Codex 的 skills 文件夹里还没有东西'))]))], node)
}

async function skillPage({ skill }) {
  const mine = view
  const body = await call('skills:body', skill.name)
  if (view !== mine) return
  const remove = async () => { if (!confirm(t('不要「{name}」了？只删这边的副本，原来的文件不动。', { name: skill.name }))) return; await call('skills:remove', skill.name); await go({ page: 'list' }) }
  show([toList(), ...lead(skill.name, skill.summary), ...group(t('她会照着这个做'), el('div', { class: 'preview', tabIndex: 0 }, body)), skill.hasScripts && risk(t('里面有要运行的脚本，她跑不了，用到那一步会照实告诉你。')), foot(el('button', { class: 'soft danger', onclick: remove }, t('不要了')))].filter(Boolean))
}

const PAGES = { list: listPage, add: addPage, server: serverPage, shelf: shelfPage, skill: skillPage }
