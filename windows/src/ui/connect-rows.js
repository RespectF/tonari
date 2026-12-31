import { call } from './form.js'
import { msg, t } from './i18n.js'
import { el } from './icons.js'

const DONE = { claude: msg('接好了，新开的会话生效'), codex: msg('接好了。还差一步：在 Codex 里输入 /hooks 信任 desk-pet，桌面版在「设置 → Hooks」'), deepseek: msg('接好了，几秒后生效；没反应就重开 DeepSeek Harness') }

/** 每个编程助手一行：装没装、接没接，一键接上。设置和引导共用 */
export function connectRows(apps) {
  return apps.map((app) => {
    const say = el('small', { role: 'status' }, app.isConnected ? t('已接上') : app.isInstalled ? t('还没接') : t('没找到'))
    const button = el('button', { class: 'soft', disabled: !app.isInstalled, 'aria-label': t('接上 {name}', { name: app.name }) }, app.isConnected ? t('重新接') : t('接上'))
    const row = el('div', { class: `line app${app.isInstalled ? '' : ' missing'}` }, el('span', { class: `dot${app.isConnected ? ' on' : ''}` }), el('span', { class: 'text' }, el('b', {}, app.name), say), button)
    button.addEventListener('click', async () => {
      button.disabled = true
      say.classList.remove('bad')
      say.textContent = t('正在接…')
      try {
        await call('connect:join', app.id)
        say.textContent = t(DONE[app.id])
        row.querySelector('.dot').classList.add('on')
        button.textContent = t('重新接')
      } catch (error) {
        say.textContent = error.message
        say.classList.add('bad')
      }
      button.disabled = false
    })
    return row
  })
}
