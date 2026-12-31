import { el, icon } from './icons.js'
import { bar, call, field, group, lead, refresh, show } from './settings.js'

let selected = null

function segments(choices, value, onpick) {
  return el('div', { class: 'segments' }, ...choices.map(([title, id]) => el('button', { 'aria-pressed': id === value, onclick: () => onpick(id) }, title)))
}

function brainFields(form, providers, rerender, tell) {
  const text = (key, props) => { const input = el('input', { type: 'text', value: form.brain[key], oninput: () => { form.brain[key] = input.value }, ...props }); return input }
  const kind = field('接入', segments([['Claude Code', 'claude-code'], ['自己的模型 API', 'api']], form.brain.kind, (id) => { if (id !== form.brain.kind) Object.assign(form.brain, { kind: id, model: id === 'claude-code' ? 'sonnet' : '' }); rerender() }))
  if (form.brain.kind === 'claude-code') {
    return [group('用什么模型说话', kind, field('模型', text('model', { placeholder: 'sonnet' })), field('程序位置', text('path', { placeholder: '自动寻找 claude.exe' }))), [el('p', { class: 'foot' }, '用本机已登录的 Claude Code，走你的订阅额度，不需要密钥。')]].flat()
  }
  const presets = el('select', { 'aria-label': '常用接口', onchange: async () => {
    if (!presets.value) return
    Object.assign(form.brain, { baseURL: presets.value, model: '' })
    Object.assign(form, { key: '', hasKey: await call('settings:key', presets.value) })
    rerender()
  } }, el('option', { value: '' }, '常用'), ...providers.map(([name, url]) => el('option', { value: url }, name)))
  const key = el('input', { type: 'password', value: form.key, autocomplete: 'off', oninput: () => { form.key = key.value } })
  const forget = el('button', { class: 'soft', onclick: async () => { await call('settings:forget-key', form.brain.baseURL); showKey(false) } }, '删除')
  const showKey = (hasKey) => {
    form.hasKey = hasKey
    forget.hidden = !hasKey
    key.placeholder = hasKey ? '已保存，留空就继续用它' : '粘贴你的 API key'
  }
  showKey(form.hasKey)
  // 密钥按地址分开存，换了地址就重新看有没有存过
  const address = text('baseURL', { placeholder: 'https://api.deepseek.com/v1', onchange: async () => showKey(await call('settings:key', form.brain.baseURL)) })
  const model = text('model', { list: 'models', placeholder: '例如 deepseek-chat' })
  model.setAttribute('list', 'models')
  const list = el('datalist', { id: 'models' })
  const load = el('button', { class: 'soft', onclick: async () => {
    tell('正在读取模型列表……')
    try {
      const names = await call('settings:models', { baseURL: form.brain.baseURL, key: form.key })
      list.replaceChildren(...names.map((name) => el('option', { value: name })))
      tell(names.length ? `读到 ${names.length} 个模型，点模型框挑一个` : '这个接口没有给出模型列表，手动填一下')
    } catch (error) { tell(error.message, true) }
  } }, '读取列表')
  return [...group('用什么模型说话', kind, field('接口地址', address, presets), field('密钥', key, forget), field('模型', model, list, load)),
    el('p', { class: 'foot' }, '支持 OpenAI 兼容接口。密钥用你的 Windows 账户加密后存在本机，只发给上面这个地址，费用由服务商向你收取。')]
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
    tell('稍等……')
    try { const result = await work(); done(result) } catch (error) { tell(error.message, true) }
  }
  const payload = () => ({ id: person.id, form, isActive: !isActive })
  const { node, tell } = bar(
    person.isChanged && el('button', { class: 'soft', onclick: act(() => call('settings:reset-character', person.id), refresh) }, '恢复预设'),
    el('button', { class: 'soft', onclick: act(() => call('settings:try', payload()), (reply) => tell(`${form.name}：${reply}`)) }, '试一句'),
    el('button', { class: 'primary', onclick: act(() => call('settings:save-character', payload()), async () => { await refresh() }) }, isActive ? '保存' : '保存并换她上桌'))
  const area = (key, rows) => { const input = el('textarea', { rows, oninput: () => { form[key] = input.value } }); input.value = form[key]; return input }
  const name = el('input', { type: 'text', value: form.name, maxLength: 20, oninput: () => { form.name = name.value } })
  const cards = data.people.map((item) => el('button', { class: 'person', style: `--own:${item.accent}`, 'aria-pressed': item.id === person.id, onclick: () => { selected = item.id; refresh() } },
    el('span', { class: 'stage' }, el('img', { src: item.portrait, alt: '' })), el('b', {}, item.name), el('small', {}, item.tagline), item.id === active && el('span', { class: 'tag' }, '在桌上')))
  const addCard = el('button', { class: 'person add', onclick: act(() => call('settings:add-figure'), async (id) => { if (id) { selected = id; await refresh() } else tell('') }) }, icon('plus'), el('b', {}, '用自己的图'), el('small', {}, '透明底 PNG，不上传'))
  const remove = act(async () => {
    if (!confirm(`删除「${person.name}」这个形象？图片和设定会移到回收站，聊天记录和日记留着。`)) return false
    await call('settings:remove-figure', person.id)
    return true
  }, async (isRemoved) => { if (isRemoved) { selected = null; await refresh() } else tell('') })
  const own = person.isOwn ? [el('p', { class: 'foot own' }, el('button', { class: 'soft', onclick: () => call('settings:open-figure', person.id) }, '打开图片文件夹'), el('button', { class: 'soft danger', onclick: remove }, '删除形象'), '想要更多动作，往文件夹里放同名的透明底 PNG，再点保存')] : []
  show([...lead('角色和模型', '挑一个人坐你旁边，再给她选个会说话的脑子。改完点保存才生效。'), el('div', { class: 'people' }, ...cards, addCard), ...own,
    ...brainFields(form, data.providers, () => draw(data, person, form, active), (...say) => tell(...say)), ...group('她是谁', field('名字', name), field('外貌', area('look', 2)), field('性格', area('persona', 7)))], node)
}
