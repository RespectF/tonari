import { apiFields, blankBrain, canReach, isFilled, offerModels, readModels, switchKind } from './api-fields.js'
import { connectRows } from './connect-rows.js'
import { call, field, foot, group, option } from './form.js'
import { whileSame } from './fresh.js'
import { languageChoices, msg, onLanguage, t } from './i18n.js'
import { el } from './icons.js'

const [she, page] = ['she', 'step'].map((id) => document.getElementById(id))
const { send, on } = window.desk
/** 用本机程序聊天的两种，装了哪个先用哪个 */
const LOCAL = {
  'claude-code': { app: 'claude', title: 'Claude Code', detail: msg('用这台电脑上登录好的 Claude Code，走订阅额度，不用填密钥'), help: 'https://code.claude.com/docs/en/setup' },
  codex: { app: 'codex', title: 'Codex', detail: msg('用这台电脑上登录好的 Codex，走 ChatGPT 额度，不用填密钥'), help: 'https://openai.com/codex/' },
}
const BREAK_MINUTES = 50

let at = 0
let data = null
let apps = []
/** 正在填的模型；她是谁变了就重新来过 */
let form = null
/** 没打过字就是 null，不会拿旧名字盖掉在设置里刚改的 */
let nickname = null
let saying = null

const STEPS = [
  { title: msg('初次见面，请多关照'), says: msg('我会坐在你的屏幕边上，陪你聊天、写日记。编程助手跑完活，也会叫你一声。'), lead: msg('花一分钟安顿一下。每一步都能跳过，以后在设置里都能改。'), body: hello },
  { title: msg('挑一个人坐你旁边'), says: msg('就选我吧？'), lead: msg('点一下就换。以后随时能换人，也能换成你自己的图。'), body: pickPerson },
  { title: msg('给她接上会说话的脑子'), says: msg('接上了我才说得出话。'), lead: msg('聊天和写日记都靠它，选一个你已经有的就行。'), body: giveBrain, leave: saveBrain },
  { title: msg('让她盯着你的编程助手'), says: msg('跑完了我叫你，你去歇会儿。'), lead: msg('跑完了、等你点头时，她会叫你。只记项目文件夹名和状态，不看代码和对话。'), body: watchWork },
  { title: msg('她该怎么叫你'), says: msg('怎么称呼你？'), lead: msg('只存在这台电脑上，聊天时会发给你选的模型。'), body: nameYou, leave: saveName },
  { title: msg('安顿好了'), says: msg('以后请多关照。'), lead: msg('记住这几下就够用了。'), body: goodbye },
]

const person = () => data.people.find((item) => item.id === data.config.character)
const isInstalled = (kind) => apps.some((app) => app.id === LOCAL[kind]?.app && app.isInstalled)
const update = (changes) => call('settings:update', changes)

/** 她预设的那种装了就用它；没装就看有没有现成的，都没有就填接口 */
function startingForm({ id, brain, hasKey }) {
  const kind = brain.kind === 'api' || isInstalled(brain.kind) ? brain.kind : Object.keys(LOCAL).find(isInstalled) ?? 'api'
  return { id, brain: kind === brain.kind ? { ...brain } : blankBrain(kind), key: '', hasKey: kind === brain.kind && hasKey }
}

async function load() {
  [data, apps] = await Promise.all([call('settings:get'), call('connect:look')])
  if (form?.id !== person().id) form = startingForm(person())
}

function drawHer() {
  const { accent, name, portrait } = person()
  document.documentElement.style.setProperty('--accent', accent)
  she.replaceChildren(el('div', { class: 'saying', role: 'status' }, saying ?? t(STEPS[at].says)), el('img', { src: portrait, alt: name }))
}

function draw() {
  const step = STEPS[at]
  const isLast = at === STEPS.length - 1
  document.title = t('初次见面')
  drawHer()
  page.replaceChildren(
    el('button', { class: 'skip', hidden: isLast, onclick: () => send('guide:over') }, t('跳过引导')),
    el('div', { class: 'content' }, el('h1', {}, t(step.title)), el('p', { class: 'lead' }, t(step.lead)), ...step.body()),
    el('div', { class: 'steps' },
      el('div', { class: 'dots', role: 'img', 'aria-label': t('第 {current} 步，共 {count} 步', { current: at + 1, count: STEPS.length }) }, ...STEPS.map((_step, index) => el('i', { class: index === at ? 'now' : index < at ? 'past' : '' }))),
      at > 0 && el('button', { class: 'soft', onclick: () => go(-1) }, t('上一步')), el('button', { class: 'primary', id: 'next', onclick: () => go(1) }, isLast ? t('开始吧') : t('下一步'))))
}

let isMoving = false
async function go(by) {
  if (isMoving) return
  isMoving = true
  const next = document.getElementById('next')
  next.disabled = true
  try {
    await STEPS[at].leave?.()
    if (at + by >= STEPS.length) { send('guide:done'); return }
    at += by
    saying = null
    await load()
    draw()
  } catch (error) {
    document.querySelector('.trial .say')?.replaceChildren(error.message)
    document.querySelector('.trial .say')?.classList.add('bad')
    next.disabled = false
  } finally { isMoving = false }
}

// —— 每一步 ——

function hello() {
  const tongues = languageChoices().map(([name, language]) => el('button', { class: 'way', role: 'radio', 'aria-checked': data.config.language === language, onclick: () => update({ language }) }, el('span', { class: 'text' }, el('b', {}, name))))
  return [el('h2', {}, t('语言 Language')), el('div', { class: 'ways tongues', role: 'radiogroup', 'aria-label': t('语言 Language') }, ...tongues)]
}

function pickPerson() {
  const pick = async (id) => {
    if (id === data.config.character) return
    await call('guide:pick', id)
    await load()
    draw()
  }
  const faces = data.people.filter((item) => !item.isOwn).map((item) => el('button', { class: 'face', style: `--own:${item.accent}`, 'aria-pressed': item.id === data.config.character, onclick: () => pick(item.id) },
    el('span', { class: 'stage' }, el('img', { src: item.portrait, alt: '' })), el('b', {}, item.name), el('small', {}, item.tagline)))
  return [el('div', { class: 'faces' }, ...faces)]
}

/** 自带的角色里有用这一家的，先填上它的模型名 */
const modelAt = (address) => data.people.map(({ brain }) => brain).find((brain) => brain.kind === 'api' && brain.baseURL === address)?.model ?? ''

/** 没填模型名也能先看地址和密钥通不通：读一遍列表给你选。只有一个就直接用，返回真表示能接着试了 */
async function findModel(tell) {
  const field = document.querySelector('[list=models]')
  const names = await readModels(form)
  if (!names) tell('')
  if (!names || !field.isConnected) return false
  offerModels(names)
  if (names.length === 1) {
    [form.brain.model] = names
    field.value = form.brain.model
    return true
  }
  if (names.length) tell(t('能连上，找到 {count} 个模型。选一个，再测一次', { count: names.length }), 'good')
  else tell(t('这个接口没有给出模型列表，手动填一下'), true)
  field.focus()
  return false
}

function giveBrain() {
  const say = el('span', { class: 'say', role: 'status' })
  const tell = (text, look = false) => { say.textContent = text; say.className = `say${look === true ? ' bad' : look ? ` ${look}` : ''}` }
  const way = (kind, title, detail, state) => el('button', { class: 'way', role: 'radio', 'aria-checked': form.brain.kind === kind, onclick: () => { switchKind(form, kind); draw() } },
    el('span', { class: 'text' }, el('b', {}, title), el('small', {}, detail)), state)
  const isAPI = form.brain.kind === 'api'
  const ask = () => whileSame(form, () => call('settings:try', { id: person().id, form: { ...person(), brain: form.brain, key: form.key } }))
  const button = el('button', { class: 'soft', onclick: async () => {
    if (isAPI && form.brain.baseURL.trim() && !canReach(form)) { tell(t('先填上密钥，再测试'), true); return }
    button.disabled = true
    tell(t('正在试…'))
    try {
      const canAsk = !isAPI || form.brain.model.trim() || await findModel(tell)
      const reply = canAsk ? await ask() : null
      if (canAsk && !reply) tell('')
      // 翻了页或者换了人，这句也不算了
      if (reply && button.isConnected) {
        saying = reply
        drawHer()
        tell(t('连上了'), 'good')
      }
    } catch (error) { tell(error.message, true) }
    button.disabled = false
  } }, t('测试连接'))
  return [
    el('div', { class: 'ways', role: 'radiogroup' },
      ...Object.entries(LOCAL).map(([kind, { title, detail }]) => way(kind, title, t(detail), el('span', { class: `state${isInstalled(kind) ? ' on' : ''}` }, isInstalled(kind) ? t('已装好') : t('没找到')))),
      way('api', t('自己的模型 API'), t('填接口地址和密钥。DeepSeek、OpenAI、Kimi、本机 Ollama 都行'))),
    isAPI && el('div', { class: 'more' }, ...group(null, ...apiFields(form, data.providers, draw, tell, modelAt))),
    !isAPI && !isInstalled(form.brain.kind) && foot(t('装好、登录一次就能用。'), ' ', el('button', { class: 'link', onclick: () => send('link:open', LOCAL[form.brain.kind].help) }, t('怎么安装'))),
    el('div', { class: 'trial' }, button, say),
    foot(t('先不接也行，以后在设置里接')),
  ].filter(Boolean)
}

/** 没填完就当先不接，不拦着往下走 */
async function saveBrain() {
  const { id, brain, key } = form
  const isUsable = brain.kind === 'api' ? isFilled(form) : isInstalled(brain.kind)
  if (!isUsable) return
  await call('settings:save-character', { id, form: { ...person(), brain, key } })
  form = null
}

function watchWork() {
  const isBare = apps.every((app) => !app.isInstalled)
  return [...group(null, ...connectRows(apps)), isBare && foot(t('没装这些也没关系，跳过就好。'))].filter(Boolean)
}

function nameYou() {
  const { config } = data
  const name = el('input', { type: 'text', value: nickname ?? config.me.name, maxLength: 20, placeholder: t('不填也行'), oninput: () => { nickname = name.value } })
  const toggle = (title, detail, isOn, change) => { const box = el('input', { type: 'checkbox', checked: isOn, onchange: () => update(change(box.checked)) }); return option(title, detail, box) }
  requestAnimationFrame(() => name.focus())
  return [...group(null, field(t('名字'), name)), ...group(t('她平时会做的'),
    toggle(t('坐久了提醒我'), t('连着用电脑 {minutes} 分钟，叫你起来走走', { minutes: BREAK_MINUTES }), config.breakMinutes > 0, (isOn) => ({ breakMinutes: isOn ? BREAK_MINUTES : 0 })),
    toggle(t('每晚写日记'), t('每晚用一次模型'), config.diary, (diary) => ({ diary })),
    toggle(t('开机自动出现'), t('登录 Windows 后她自己出来'), config.openAtLogin, (openAtLogin) => ({ openAtLogin })))]
}

async function saveName() {
  const { me } = data.config
  if (nickname !== null && nickname.trim() !== me.name) await call('settings:me', { ...me, name: nickname })
}

function goodbye() {
  const tips = [[msg('点一下'), msg('打开聊天')], [msg('按住拖动'), msg('换个位置')], [msg('拖到屏幕边'), msg('藏起来，只露脑袋')], [msg('右键'), msg('换装、换人、打开设置')], [msg('来回摸头'), msg('哄她开心')]]
  return [el('div', { class: 'group tips' }, ...tips.map(([act, result]) => el('div', { class: 'line' }, el('b', {}, t(act)), el('span', {}, t(result)))))]
}

window.addEventListener('keydown', (event) => {
  // 按钮和下拉框自己会用回车；输入法选字时的回车不算
  if (event.key === 'Enter' && !event.isComposing && !['BUTTON', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) go(1)
})
onLanguage(async () => { await load(); draw() })
// 从别处换了人，第三步填的是另一个角色的，要重画
on('settings:changed', async () => { const { id } = form; await load(); if (form.id === id) drawHer(); else draw() })
await load()
draw()
