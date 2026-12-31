import { el, icon } from './icons.js'
import { apiFields, switchKind } from './api-fields.js'
import { whileSame } from './fresh.js'
import { bar, call, field, foot, group, lead } from './form.js'
import { msg, t } from './i18n.js'
import { refresh, show } from './settings.js'

let selected = null

function segments(choices, value, onpick) {
  return el('div', { class: 'segments' }, ...choices.map(([title, id]) => el('button', { 'aria-pressed': id === value, onclick: () => onpick(id) }, title)))
}

/** 用本机程序聊天的两种：模型框里的提示、自动找哪个程序、说明 */
const LOCAL = {
  'claude-code': ['sonnet', msg('自动寻找 claude.exe'), msg('用本机已登录的 Claude Code，走你的订阅额度，不需要密钥。')],
  codex: [msg('留空用账号默认的'), msg('自动寻找 codex.exe'), msg('用本机已登录的 Codex（ChatGPT 桌面版自带），走你的 ChatGPT 额度，不需要密钥。')],
}

function brainFields(form, providers, rerender, tell) {
  const kind = field(t('接入'), segments([['Claude Code', 'claude-code'], ['Codex', 'codex'], [t('自己的模型 API'), 'api']], form.brain.kind, (id) => { switchKind(form, id); rerender() }))
  if (form.brain.kind === 'api') return [...group(t('用什么模型说话'), kind, ...apiFields(form, providers, rerender, tell)), foot(t('支持 OpenAI 兼容接口。密钥用你的 Windows 账户加密后存在本机，只发给上面这个地址，费用由服务商向你收取。'))]
  const text = (key, placeholder) => { const input = el('input', { type: 'text', value: form.brain[key], placeholder, oninput: () => { form.brain[key] = input.value } }); return input }
  const [model, program, note] = LOCAL[form.brain.kind]
  return [...group(t('用什么模型说话'), kind, field(t('模型'), text('model', t(model))), field(t('程序位置'), text('path', t(program)))), foot(t(note))]
}

const formOf = (person) => ({ name: person.name, look: person.look, persona: person.persona, brain: { ...person.brain }, key: '', hasKey: person.hasKey })

export function renderPeople(data) {
  const active = data.config.character
  const person = data.people.find((item) => item.id === selected) ?? data.people.find((item) => item.id === active)
  draw(data, person, formOf(person), active)
}

function draw(data, person, form, active) {
  const isActive = person.id === active
  const act = (work, done) => async () => {
    tell(t('稍等……'))
    try { const result = await work(); done(result) } catch (error) { tell(error.message, true) }
  }
  const payload = () => {
    const { name, look, persona, brain, key } = form
    return { id: person.id, form: { name, look, persona, brain, key }, isActive: !isActive }
  }
  const { node, tell } = bar(
    person.isChanged && el('button', { class: 'soft', onclick: act(() => call('settings:reset-character', person.id), refresh) }, t('恢复预设')),
    el('button', { class: 'soft', onclick: act(() => whileSame(form, () => call('settings:try', payload())), (reply) => tell(reply ? t('{name}：{reply}', { name: form.name, reply }) : '')) }, t('测试连接')),
    el('button', { class: 'primary', onclick: act(() => call('settings:save-character', payload()), async () => { await refresh() }) }, isActive ? t('保存') : t('保存并换她上桌')))
  const area = (key, rows) => { const input = el('textarea', { rows, oninput: () => { form[key] = input.value } }); input.value = form[key]; return input }
  const name = el('input', { type: 'text', value: form.name, maxLength: 20, oninput: () => { form.name = name.value } })
  const cards = data.people.map((item) => el('button', { class: 'person', style: `--own:${item.accent}`, 'aria-pressed': item.id === person.id, onclick: () => { selected = item.id; refresh() } },
    el('span', { class: 'stage' }, el('img', { src: item.portrait, alt: '' })), el('b', {}, item.name), el('small', {}, item.tagline), item.id === active && el('span', { class: 'tag' }, t('在桌上'))))
  const addCard = el('button', { class: 'person add', onclick: act(() => call('settings:add-figure'), async (id) => { if (id) { selected = id; await refresh() } else tell('') }) }, icon('plus'), el('b', {}, t('用自己的图')), el('small', {}, t('透明底 PNG')))
  const remove = act(async () => {
    if (!confirm(t('删除「{name}」这个形象？图片和设定会移到回收站，聊天记录和日记留着。', { name: person.name }))) return false
    await call('settings:remove-figure', person.id)
    return true
  }, async (isRemoved) => { if (isRemoved) { selected = null; await refresh() } else tell('') })
  const own = person.isOwn ? [el('p', { class: 'foot own' }, el('button', { class: 'soft', onclick: () => call('settings:open-figure', person.id) }, t('打开图片文件夹')), el('button', { class: 'soft danger', onclick: remove }, t('删除形象')), t('想加动作，放进同名的透明底 PNG，再点保存'))] : []
  show([...lead(t('角色和模型'), t('挑一个人坐你旁边，再给她选个会说话的脑子。改完点保存才生效。')), el('div', { class: 'people' }, ...cards, addCard), ...own,
    ...brainFields(form, data.providers, () => draw(data, person, form, active), (...say) => tell(...say)), ...group(t('她是谁'), field(t('名字'), name), field(t('外貌'), area('look', 2)), field(t('性格'), area('persona', 7)))], node)
}
