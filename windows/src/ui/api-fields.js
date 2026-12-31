import { call, field } from './form.js'
import { t } from './i18n.js'
import { el } from './icons.js'

export const blankBrain = (kind) => ({ kind, model: kind === 'claude-code' ? 'sonnet' : '', path: '', baseURL: '' })

/** 换一种接法；原来填的留着，切回来还在 */
export function switchKind(form, kind) {
  const { brain, key, hasKey } = form
  if (brain.kind === kind) return
  const drafts = { ...form.drafts, [brain.kind]: { brain, key, hasKey } }
  Object.assign(form, drafts[kind] ?? { brain: blankBrain(kind), key: '', hasKey: false }, { drafts })
}

/** 填全了没有：本机的服务可以没有密钥 */
export const isFilled = ({ brain, key, hasKey }) => brain.kind !== 'api' || Boolean(brain.baseURL.trim() && brain.model.trim() && (key.trim() || hasKey || brain.baseURL.trim().startsWith('http:')))

/** 自己的模型 API：地址、密钥、模型。`form` 里的 `brain`、`key`、`hasKey` 直接改；`rerender()` 整块重画 */
export function apiFields(form, providers, rerender, tell) {
  const text = (key, props) => { const input = el('input', { type: 'text', value: form.brain[key], oninput: () => { form.brain[key] = input.value }, ...props }); return input }
  const presets = el('select', { 'aria-label': t('常用接口'), onchange: async () => {
    if (!presets.value) return
    Object.assign(form.brain, { baseURL: presets.value, model: '' })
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
  const address = text('baseURL', { placeholder: 'https://api.deepseek.com/v1', onchange: async () => showKey(await call('settings:key', form.brain.baseURL)) })
  const model = text('model', { placeholder: t('例如 deepseek-chat') })
  model.setAttribute('list', 'models')
  const list = el('datalist', { id: 'models' })
  const load = el('button', { class: 'soft', onclick: async () => {
    tell(t('正在读取模型列表……'))
    try {
      const names = await call('settings:models', { baseURL: form.brain.baseURL, key: form.key })
      list.replaceChildren(...names.map((name) => el('option', { value: name })))
      tell(names.length ? t('读到 {count} 个模型，点模型框挑一个', { count: names.length }) : t('这个接口没有给出模型列表，手动填一下'))
    } catch (error) { tell(error.message, true) }
  } }, t('读取列表'))
  return [field(t('接口地址'), address, presets), field(t('密钥'), key, forget), field(t('模型'), model, list, load)]
}
