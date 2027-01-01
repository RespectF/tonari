import { connectRows } from './connect-rows.js'
import { bar, call, choice, field, foot, group, lead, option } from './form.js'
import { languageChoices, msg, onLanguage, roomy, t } from './i18n.js'
import { avatar, el, icon, iconButton } from './icons.js'
import { abilitiesChanged, leaveAbilities, renderAbilities } from './settings-abilities.js'
import { renderPeople } from './settings-people.js'
import { playGroup } from './settings-play.js'
import { leaveSchedule, renderSchedule, scheduleChanged } from './settings-schedule.js'

const [nav, page] = ['nav', 'page'].map((id) => document.getElementById(id))
const TABS = [['people', 'person', msg('角色和模型'), renderPeople], ['me', 'card', msg('关于我'), renderMe], ['memory', 'book', msg('长期记忆'), renderMemory], ['abilities', 'spark', msg('本事'), renderAbilities],
  ['schedule', 'clock', msg('定时'), renderSchedule], ['habits', 'sun', msg('日常'), renderHabits], ['work', 'bell', msg('工作提醒'), renderWork]]
let tab = 'people'
let data = null

export const show = (body, footer = null) => page.replaceChildren(...[el('div', { class: 'body' }, ...body), footer].filter(Boolean))

async function loadNav() {
  document.title = t('邻桌设置')
  data = await call('settings:get')
  const active = data.people.find((person) => person.id === data.config.character)
  document.documentElement.style.setProperty('--accent', active.accent)
  nav.replaceChildren(el('div', { class: 'me' }, avatar(active, 36), el('div', {}, el('b', {}, active.name), el('small', {}, t('现在在桌面上')))),
    ...TABS.map(([id, symbol, title]) => el('button', { ...(id === tab ? { 'aria-current': 'page' } : {}), 'data-tab': id, onclick: () => { leaveAbilities(); leaveSchedule(); tab = id; refresh() } }, icon(symbol), t(title))), el('small', { class: 'version' }, `${t('邻桌')} ${data.version}`))
}

export async function refresh() {
  await loadNav()
  TABS.find(([id]) => id === tab)[3](data)
}

function renderMe({ config: { me } }) {
  const name = el('input', { type: 'text', value: me.name, maxLength: 20, placeholder: t('她平时怎么称呼你') })
  const age = el('input', { type: 'text', value: me.age ?? '', maxLength: 6, placeholder: t('不想说就空着') })
  const about = el('textarea', { rows: 5, maxLength: 300, placeholder: t('做什么的、喜欢什么、希望她怎么跟你相处') })
  about.value = me.about
  const { node, tell } = bar(el('button', { class: 'primary', onclick: async () => {
    try { await call('settings:me', { name: name.value, age: age.value, about: about.value }); tell(t('存好了，聊天和日记马上会用上')) } catch (error) { tell(error.message, true) }
  } }, t('保存')))
  show([...lead(t('关于我'), t('让她们知道你是谁，几个角色共用。都可以不填，填了更像在跟你说话。')), ...group(null, field(t('名字'), name), field(t('年龄'), age), field(t('描述'), about)), el('p', { class: 'foot' }, t('只存在本机。聊天、写日记、整理记忆时会发给当前选的模型，别写密码、证件号这类东西。'))], node)
}

/** 她惦记着、到时候会主动问的事 */
function careGroup({ config, cares }) {
  const toggle = el('input', { type: 'checkbox', checked: config.care, onchange: () => call('settings:update', { care: toggle.checked }) })
  const detail = `${t('提到以后的大事，比如「周五要演示」，她会记下来，到时候主动问一次。一天最多问一件，每次用一次模型。')}${config.tools ? '' : ` ${t('要先在「日常」里打开「动手帮忙」，她才记得下来。')}`}`
  const rows = cares.map((item) => el('div', { class: 'line' }, el('span', { class: 'text' }, item.about), el('small', { class: 'when' }, t('{when}问', { when: item.when })), iconButton('trash', t('不用问了：{about}', { about: item.about }), async () => { await call('settings:stop-caring', item.id); refresh() })))
  return group(t('她惦记着的'), option(t('惦记我提过的事，事后问一句'), detail, toggle), ...(rows.length ? rows : [el('div', { class: 'line empty' }, t('现在没有惦记着的事'))]))
}

function renderMemory({ config, notes, cares }) {
  const edit = async (action, more = {}) => { await call('settings:memory', { action, ...more }); refresh() }
  const input = el('input', { type: 'text', maxLength: roomy(100), placeholder: t('加一条，例如：对方不吃香菜'), onkeydown: (event) => { if (event.key === 'Enter' && !event.isComposing && input.value.trim()) edit('add', { text: input.value }) } })
  const toggle = el('input', { type: 'checkbox', checked: config.memory, onchange: () => call('settings:update', { memory: toggle.checked }) })
  const rows = [...notes].reverse().map((note) => {
    const text = el('input', { type: 'text', value: note.text, maxLength: roomy(100), 'aria-label': t('改这条记忆'), onchange: () => edit('update', { id: note.id, text: text.value }) })
    return el('div', { class: 'line' }, text, iconButton('trash', t('忘掉这条'), () => edit('remove', { id: note.id })))
  })
  const clear = notes.length > 0 && el('button', { class: 'soft danger', onclick: () => { if (confirm(t('{count} 条都忘掉？找不回来。', { count: notes.length }))) edit('clear') } }, t('全部忘掉…'))
  show([...lead(t('长期记忆'), t('几个角色共用，存在本机，聊天时会发给你当前选的模型。聊得多了或每晚 10 点后自动整理。')), ...group(null, option(t('让她们记住关于我的事'), t('关掉后不再整理，也不带进聊天'), toggle)),
    ...group(t('她们记得的 {count} 件事', { count: notes.length }), el('div', { class: 'line' }, input, el('button', { class: 'soft', onclick: () => { if (input.value.trim()) edit('add', { text: input.value }) } }, t('加上'))), ...rows), el('p', { class: 'foot' }, clear), ...careGroup({ config, cares })])
}

function renderHabits({ config, sizes, outfits }) {
  const save = (key, value) => call('settings:update', { [key]: value })
  const toggle = (title, detail, key) => { const box = el('input', { type: 'checkbox', checked: config[key], onchange: () => save(key, box.checked) }); return option(title, detail, box) }
  const choose = (title, detail, key, choices, read = (value) => value) => option(title, detail, choice(config[key], choices, (value) => save(key, read(value))))
  const closet = Object.entries(outfits).map(([id, name]) => [t(name), id])
  show([...lead(t('日常'), t('她平时怎么陪你。这里改了马上生效。')),
    ...group(null, choose(t('语言 Language'), t('界面和她说的话一起换，聊过的不变'), 'language', languageChoices())),
    ...group(t('什么时候开口'), toggle(t('安静一会儿'), t('不主动说话，只在你点她时聊。你定的提醒到点还是会响'), 'quiet'), choose(t('久坐提醒'), t('连着用电脑多久，叫你起来走走'), 'breakMinutes', [[t('不提醒'), 0], [t('25 分钟'), 25], [t('50 分钟'), 50], [t('90 分钟'), 90]], Number), toggle(t('过节送祝福'), t('春节、中秋、圣诞这些日子，说句话放个特效'), 'festivals'), toggle(t('每晚写日记'), t('10 点以后写一篇，会用一次模型'), 'diary')),
    ...group(t('能做什么'), toggle(t('动手帮忙'), t('打开应用、找文件、定提醒、记事。有影响的事会先问你'), 'tools'),
      toggle(t('在后台办交代的事'), t('要好几步的事，她接下来慢慢办，办完告诉你。要留下东西的步骤会先问你'), 'tasks'), choose(t('每天最多接几件'), t('每件最多用 30 次工具，都算你的模型额度'), 'tasksPerDay', [3, 10, 30].map((count) => [t('{count} 件', { count }), count]), Number)),
    ...playGroup(config, save, refresh),
    ...group(t('样子'), choose(t('大小'), '', 'height', sizes.map(([name, value]) => [t(name), value]), Number), closet.length > 0 && choose(t('换装'), t('自动会跟着节日、早晚和季节换'), 'outfit', [[t('自动'), 'auto'], [t('平时那身'), 'usual'], ...closet]), toggle(t('没事时躲到屏幕边上'), t('一会儿没理她，就缩到右边只露个脑袋。也可以直接把她拖到边上'), 'autoHide')),
    ...group(t('启动'), toggle(t('开机自动出现'), t('登录 Windows 后她自己出来'), 'openAtLogin')),
    ...group(null, option(t('新人引导'), t('换人、接模型、接编程助手，一步步带你走'), el('button', { class: 'soft', onclick: () => window.desk.send('guide:open') }, t('再看一遍'))))])
}

async function renderWork({ command, heard }) {
  const copy = el('button', { class: 'soft', onclick: () => { window.desk.send('text:copy', `${command} claude`); copy.textContent = t('复制好了 ✓'); setTimeout(() => { copy.textContent = t('复制安装命令') }, 1800) } }, t('复制安装命令'))
  const rows = connectRows(await call('connect:look'))
  if (tab !== 'work') return
  show([...lead(t('工作提醒'), t('谁干完活了、谁在等你点头，她会告诉你。')),
    ...group(null, el('div', { class: 'line' }, el('span', { class: 'text' }, el('span', { class: `dot${heard ? ' on' : ''}` }), heard ?? t('一天内没收到过消息')))), ...group(t('接上你的编程助手'), ...rows),
    foot(t('只往本机写项目文件夹名和状态，不记对话内容。')),
    ...group(t('想自己来'), el('div', { class: 'line' }, el('span', { class: 'code' }, `${command} claude`), copy)), foot(t('把命令粘贴到 PowerShell 或命令提示符里运行，末尾换成 codex 或 deepseek，就是接 Codex 或 DeepSeek Harness。')), foot(t('装好后要在 Codex 里输入 /hooks 点一次信任，桌面版在「设置 → Hooks」。'))])
}

// 她换装、换人时会通知过来；有输入框的几页不重画，免得没保存的字丢掉
window.desk.on('settings:changed', async () => {
  if (['habits', 'work'].includes(tab)) { refresh(); return }
  await loadNav()
  if (tab === 'abilities') abilitiesChanged()
})
window.desk.on('schedule:changed', () => { if (tab === 'schedule') scheduleChanged() })
onLanguage(refresh)
refresh()
