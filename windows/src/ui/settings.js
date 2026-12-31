import { avatar, el, icon, iconButton } from './icons.js'
import { renderPeople } from './settings-people.js'

const [nav, page] = ['nav', 'page'].map((id) => document.getElementById(id))
const TABS = [['people', 'person', '角色和模型', renderPeople], ['me', 'card', '关于我', renderMe], ['memory', 'book', '长期记忆', renderMemory], ['habits', 'sun', '日常', renderHabits], ['work', 'bell', '工作提醒', renderWork]]
let tab = 'people'
let data = null

/** 主进程把出错原因放在 error 里带回来 */
export async function call(name, value) {
  const { error, value: result } = await window.desk.call(name, value)
  if (error) throw new Error(error)
  return result
}

export const lead = (title, summary) => [el('h1', {}, title), el('p', { class: 'lead' }, summary)]
export const group = (title, ...lines) => [title && el('h2', {}, title), el('div', { class: 'group' }, ...lines.filter(Boolean))].filter(Boolean)
export const field = (label, ...controls) => el('div', { class: 'line' }, el('span', { class: 'label' }, label), ...controls)
const option = (title, detail, control) => el('label', { class: 'line' }, el('span', { class: 'text' }, el('b', {}, title), el('small', {}, detail)), control)

export function bar(...buttons) {
  const say = el('span', { class: 'say', role: 'status' })
  const tell = (text, isBad = false) => { say.textContent = text; say.classList.toggle('bad', isBad) }
  return { node: el('div', { class: 'bar' }, say, ...buttons), tell }
}

export const show = (body, footer = null) => page.replaceChildren(...[el('div', { class: 'body' }, ...body), footer].filter(Boolean))

async function loadNav() {
  data = await call('settings:get')
  const active = data.people.find((person) => person.id === data.config.character)
  document.documentElement.style.setProperty('--accent', active.accent)
  nav.replaceChildren(el('div', { class: 'me' }, avatar(active, 36), el('div', {}, el('b', {}, active.name), el('small', {}, '现在在桌面上'))),
    ...TABS.map(([id, symbol, title]) => el('button', { ...(id === tab ? { 'aria-current': 'page' } : {}), onclick: () => { tab = id; refresh() } }, icon(symbol), title)), el('small', { class: 'version' }, `邻桌 ${data.version}`))
}

export async function refresh() {
  await loadNav()
  TABS.find(([id]) => id === tab)[3](data)
}

function renderMe({ config: { me } }) {
  const name = el('input', { type: 'text', value: me.name, maxLength: 20, placeholder: '她平时怎么称呼你' })
  const age = el('input', { type: 'text', value: me.age ?? '', maxLength: 6, placeholder: '不想说就空着' })
  const about = el('textarea', { rows: 5, maxLength: 300, placeholder: '做什么的、喜欢什么、希望她怎么跟你相处' })
  about.value = me.about
  const { node, tell } = bar(el('button', { class: 'primary', onclick: async () => {
    try { await call('settings:me', { name: name.value, age: age.value, about: about.value }); tell('存好了，聊天和日记马上会用上') } catch (error) { tell(error.message, true) }
  } }, '保存'))
  show([...lead('关于我', '让她们知道你是谁，几个角色共用。都可以不填，填了更像在跟你说话。'), ...group(null, field('名字', name), field('年龄', age), field('描述', about)), el('p', { class: 'foot' }, '只存在本机。聊天、写日记、整理记忆时会发给当前选的模型，别写密码、证件号这类东西。')], node)
}

/** 她惦记着、到时候会主动问的事 */
function careGroup({ config, cares }) {
  const toggle = el('input', { type: 'checkbox', checked: config.care, onchange: () => call('settings:update', { care: toggle.checked }) })
  const detail = `提到以后的大事，比如「周五要演示」，她会记下来，到时候主动问一次。一天最多问一件，每次用一次模型。${config.tools ? '' : '要先在「日常」里打开「动手帮忙」，她才记得下来。'}`
  const rows = cares.map((item) => el('div', { class: 'line' }, el('span', { class: 'text' }, item.about), el('small', { class: 'when' }, `${item.when}问`), iconButton('trash', `不用问了：${item.about}`, async () => { await call('settings:stop-caring', item.id); refresh() })))
  return group('她惦记着的', option('惦记我提过的事，事后问一句', detail, toggle), ...(rows.length ? rows : [el('div', { class: 'line empty' }, '现在没有惦记着的事')]))
}

function renderMemory({ config, notes, cares }) {
  const edit = async (action, more = {}) => { await call('settings:memory', { action, ...more }); refresh() }
  const input = el('input', { type: 'text', maxLength: 100, placeholder: '加一条，例如：对方不吃香菜', onkeydown: (event) => { if (event.key === 'Enter' && !event.isComposing && input.value.trim()) edit('add', { text: input.value }) } })
  const toggle = el('input', { type: 'checkbox', checked: config.memory, onchange: () => call('settings:update', { memory: toggle.checked }) })
  const rows = [...notes].reverse().map((note) => {
    const text = el('input', { type: 'text', value: note.text, maxLength: 100, 'aria-label': '改这条记忆', onchange: () => edit('update', { id: note.id, text: text.value }) })
    return el('div', { class: 'line' }, text, iconButton('trash', '忘掉这条', () => edit('remove', { id: note.id })))
  })
  const clear = notes.length > 0 && el('button', { class: 'soft danger', onclick: () => { if (confirm(`${notes.length} 条都忘掉？找不回来。`)) edit('clear') } }, '全部忘掉…')
  show([...lead('长期记忆', '几个角色共用，存在本机，聊天时会发给你当前选的模型。聊得多了或每晚 10 点后自动整理。'), ...group(null, option('让她们记住关于我的事', '关掉后不再整理，也不带进聊天', toggle)),
    ...group(`她们记得的 ${notes.length} 件事`, el('div', { class: 'line' }, input, el('button', { class: 'soft', onclick: () => { if (input.value.trim()) edit('add', { text: input.value }) } }, '加上')), ...rows), el('p', { class: 'foot' }, clear), ...careGroup({ config, cares })])
}

function renderHabits({ config, sizes, outfits }) {
  const save = (key, value) => call('settings:update', { [key]: value })
  const toggle = (title, detail, key) => { const box = el('input', { type: 'checkbox', checked: config[key], onchange: () => save(key, box.checked) }); return option(title, detail, box) }
  const choose = (title, detail, key, choices, read = (value) => value) => {
    const select = el('select', { onchange: () => save(key, read(select.value)) }, ...choices.map(([name, value]) => el('option', { value }, name)))
    select.value = String(config[key])
    return option(title, detail, select)
  }
  const closet = Object.entries(outfits).map(([id, name]) => [name, id])
  show([...lead('日常', '她平时怎么陪你。这里改了马上生效。'),
    ...group('什么时候开口', toggle('安静一会儿', '不主动说话，只在你点她时聊。你定的提醒到点还是会响', 'quiet'), choose('久坐提醒', '连着用电脑多久，叫你起来走走', 'breakMinutes', [['不提醒', 0], ['25 分钟', 25], ['50 分钟', 50], ['90 分钟', 90]], Number), toggle('过节送祝福', '春节、中秋、圣诞这些日子，说句话放个特效', 'festivals'), toggle('每晚写日记', '10 点以后写一篇，会用一次模型', 'diary')),
    ...group('能做什么', toggle('动手帮忙', '打开应用、找文件、定提醒、记事。有影响的事会先问你', 'tools')),
    ...group('样子', choose('大小', '', 'height', sizes, Number), closet.length > 0 && choose('换装', '自动会跟着节日、早晚和季节换', 'outfit', [['自动', 'auto'], ['平时那身', 'usual'], ...closet]), toggle('没事时躲到屏幕边上', '一会儿没理她，就缩到右边只露个脑袋。也可以直接把她拖到边上', 'autoHide')),
    ...group('启动', toggle('开机自动出现', '登录 Windows 后她自己出来', 'openAtLogin'))])
}

function renderWork({ command, heard }) {
  const code = `${command} claude`
  const copy = el('button', { class: 'soft', onclick: () => { window.desk.send('text:copy', code); copy.textContent = '复制好了 ✓'; setTimeout(() => { copy.textContent = '复制安装命令' }, 1800) } }, '复制安装命令')
  show([...lead('工作提醒', '谁干完活了、谁在等你点头，她会告诉你。'),
    ...group('Claude Code', el('div', { class: 'line' }, el('span', { class: 'text' }, el('span', { class: `dot${heard ? ' on' : ''}` }), heard ?? '一天内没收到过消息'), copy), el('div', { class: 'line' }, el('span', { class: 'code' }, code))),
    el('p', { class: 'foot' }, '把命令粘贴到 PowerShell 或命令提示符里运行，装好后新开的 Claude Code 会话生效。只往本机写项目文件夹名和状态，不记对话内容。'), el('p', { class: 'foot' }, 'Codex 和 DeepSeek Harness 的提醒目前只有 Mac 版能接。')])
}

// 她换装、换人时会通知过来；有输入框的几页不重画，免得没保存的字丢掉
window.desk.on('settings:changed', () => { if (['habits', 'work'].includes(tab)) refresh(); else loadNav() })
refresh()
