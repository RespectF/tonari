import { isSecret, readPaste, shownCommand } from '../core/paste.js'
import { bar, call, field, foot, group, lead } from './form.js'
import { t } from './i18n.js'
import { el } from './icons.js'
import { go, risk, toList } from './settings-abilities.js'
import { show } from './settings.js'

/** 接一个工具：贴配置，看清楚连哪里、运行什么，再决定连不连 */
export function addPage({ text = '' }) {
  const draft = { text, name: null, secrets: [], isBusy: false }
  const box = el('textarea', { class: 'paste', spellcheck: false, 'aria-label': t('配置'), placeholder: `${t('把它 README 里的配置贴在这里')}\n\n{ "mcpServers": { … } }\nhttps://…/mcp\nnpx -y …`, oninput: () => { Object.assign(draft, { text: box.value, name: null }); understand() } })
  box.value = text
  const below = el('div', {})
  const connect = el('button', { class: 'primary', onclick: () => tryOut() }, t('连上试试'))
  const { node, tell } = bar(el('button', { class: 'soft', onclick: () => leave() }, t('算了')), connect)

  async function leave() { await call('abilities:drop'); await go({ page: 'list' }) }

  function understand() {
    const read = readPaste(draft.text)
    draft.read = read
    connect.disabled = draft.isBusy || !read || Boolean(read.error)
    tell('')
    if (!read || read.error) { below.replaceChildren(...(read ? [el('p', { class: 'wrong' }, read.error)] : [])); return }
    draft.secrets = read.secrets
    below.replaceChildren(...explain(read))
  }

  function explain(read) {
    const name = el('input', { type: 'text', value: read.name, maxLength: 20, oninput: () => { draft.name = name.value } })
    const { url } = read.how
    // 要运行的命令整条写出来，参数里的值也不遮，改了跟着变：藏在哪儿都看得见
    const target = el('span', { class: 'code' })
    const showTarget = () => { target.textContent = url ?? shownCommand(read.how, draft.secrets) }
    showTarget()
    const rows = read.secrets.map((secret, at) => {
      const input = el('input', { type: isSecret(secret.name) && secret.place !== 'arg' ? 'password' : 'text', value: secret.value, placeholder: t('要填'), 'aria-label': secret.name, oninput: () => { draft.secrets = draft.secrets.map((item, index) => (index === at ? { ...item, value: input.value } : item)); showTarget() } })
      return el('div', { class: 'line' }, el('span', { class: 'label key' }, secret.name), input)
    })
    return [...group(t('看懂了，是这样'), field(t('叫它'), name), field(url ? t('连到') : t('运行'), target), ...rows),
      rows.length > 0 && foot(t('这些用你的 Windows 账户加密后存在本机，设置文件里不留。')), read.more > 0 && foot(t('这段里一共有 {count} 个，先接第一个。', { count: read.more + 1 })),
      risk(url ? t('她用它的工具时，要查的内容会发给这个网址。只接你信得过的。') : t('这会在你电脑上运行一个程序。卡片只管她什么时候叫它，管不了它自己做什么。只接你信得过的。'))].filter(Boolean)
  }

  async function tryOut() {
    Object.assign(draft, { isBusy: true })
    connect.disabled = box.disabled = true
    tell(t('正在连，第一次可能要先下载，等一会儿……'))
    try {
      const { read, secrets } = draft
      const server = await call('abilities:try', { name: draft.name ?? read.name, how: read.how, secrets })
      if (node.isConnected) await go({ page: 'server', server, isNew: true, text: draft.text }); else await call('abilities:drop')
    } catch (error) {
      draft.isBusy = false
      connect.disabled = box.disabled = false
      tell(error.message, true)
    }
  }

  show([toList(), ...lead(t('接一个工具'), t('贴 JSON 配置、网址或一行启动命令都行。先看清楚，再决定连不连。')), box, below], node)
  understand()
  box.focus()
}
