import { call, field } from './form.js'
import { addressOf, whileSame } from './fresh.js'
import { modelsToShow } from '../core/models.js'
import { t } from './i18n.js'
import { el, icon } from './icons.js'

export const blankBrain = (kind) => ({ kind, model: kind === 'claude-code' ? 'sonnet' : '', path: '', baseURL: '' })

/** 换一种接法；原来填的留着，切回来还在 */
export function switchKind(form, kind) {
  const { brain, key, hasKey } = form
  if (brain.kind === kind) return
  const drafts = { ...form.drafts, [brain.kind]: { brain, key, hasKey } }
  Object.assign(form, drafts[kind] ?? { brain: blankBrain(kind), key: '', hasKey: false }, { drafts })
}

/** 地址和密钥够不够连一次：本机的服务可以没有密钥 */
export const canReach = ({ brain, key, hasKey }) => Boolean(brain.baseURL.trim() && (key.trim() || hasKey || brain.baseURL.trim().startsWith('http:')))

/** 填全了没有 */
export const isFilled = (form) => form.brain.kind !== 'api' || Boolean(canReach(form) && form.brain.model.trim())

/** 读这一家有哪些模型；等的时候换了地址或密钥就返回 null */
export const readModels = (form) => whileSame(form, () => call('settings:models', { baseURL: form.brain.baseURL, key: form.key }), addressOf)

/** 模型框下面的清单：读到几个列几个，点一个就选上 */
function modelList(form, model) {
  let names = []
  const list = el('div', { class: 'models', role: 'listbox', 'aria-label': t('模型') })
  const draw = () => {
    list.hidden = names.length === 0
    list.replaceChildren(...modelsToShow(names, form.brain.model).map((name) => {
      const isPicked = name === form.brain.model.trim()
      return el('button', { type: 'button', role: 'option', 'aria-selected': String(isPicked), onclick: () => { form.brain.model = name; model.value = name; draw() } }, el('span', {}, name), isPicked && icon('check'))
    }))
  }
  model.addEventListener('input', draw)
  list.offer = (found) => { names = found; draw() }
  draw()
  return list
}

/** 把读到的模型名列在模型框下面 */
export const offerModels = (names) => document.querySelector('.models')?.offer(names)

/** 自己的模型 API：地址、密钥、模型。`form` 里的 `brain`、`key`、`hasKey` 直接改；`rerender()` 整块重画；`modelAt(地址)` 给出这一家先填哪个模型 */
export function apiFields(form, providers, rerender, tell, modelAt = () => '') {
  const text = (key, props) => { const input = el('input', { type: 'text', value: form.brain[key], oninput: () => { form.brain[key] = input.value }, ...props }); return input }
  const presets = el('select', { 'aria-label': t('常用接口'), onchange: async () => {
    if (!presets.value) return
    Object.assign(form.brain, { baseURL: presets.value, model: modelAt(presets.value) })
    Object.assign(form, { key: '', hasKey: await call('settings:key', presets.value) })
    rerender()
  } }, el('option', { value: '' }, t('常用')), ...providers.map(([name, url]) => el('option', { value: url }, t(name))))
  const key = el('input', { type: 'password', value: form.key, autocomplete: 'off', oninput: () => { form.key = key.value } })
  const forget = el('button', { class: 'soft', onclick: async () => { try { await call('settings:forget-key', form.brain.baseURL); showKey(false) } catch (error) { tell(error.message, true) } } }, t('删除'))
  const showKey = (hasKey) => {
    form.hasKey = hasKey
    forget.hidden = !hasKey
    key.placeholder = hasKey ? t('已保存，留空就继续用它') : t('粘贴你的 API key')
  }
  showKey(form.hasKey)
  // 密钥按地址分开存，换了地址就重新看有没有存过
  const address = text('baseURL', { placeholder: 'https://api.deepseek.com/v1', onchange: async () => { list.offer([]); showKey(await call('settings:key', form.brain.baseURL)) } })
  const model = text('model', { placeholder: t('例如 deepseek-chat') })
  model.id = 'model'
  const list = modelList(form, model)
  const load = el('button', { class: 'soft', onclick: async () => {
    tell(t('正在读取模型列表……'))
    try {
      const names = await readModels(form)
      if (!names) { tell(''); return }
      if (!list.isConnected) return
      list.offer(names)
      tell(names.length ? t('读到 {count} 个模型，点一个就选上', { count: names.length }) : t('这个接口没有给出模型列表，手动填一下'))
    } catch (error) { tell(error.message, true) }
  } }, t('读取列表'))
  return [field(t('接口地址'), address, presets), field(t('密钥'), key, forget), field(t('模型'), model, load), list]
}
