import { call, group } from './form.js'
import { t } from './i18n.js'
import { el } from './icons.js'

const WORDS = {
  idle: ({ trouble, isChecked }) => trouble ?? (isChecked ? t('已是最新版') : ''), checking: () => t('正在检查…'), loading: ({ version, percent }) => t('正在下载 {version}，{percent}%', { version, percent }),
  ready: ({ version, trouble, willInstall }) => trouble ?? (willInstall ? t('{version} 已下好，等你不用电脑时换上', { version }) : t('{version} 已下好', { version })), installing: () => t('正在更新…'),
}

let drawn = null
/** 现在是哪一版、更新到哪一步了。只重画这一行，不动整页 */
async function redraw() {
  const view = await call('updates:get')
  if (!drawn?.isConnected) return
  const { phase, current, trouble } = view
  const isReady = phase === 'ready'
  const words = WORDS[phase](view)
  const button = el('button', { class: isReady ? 'primary' : 'soft', disabled: !isReady && phase !== 'idle', onclick: () => call(isReady ? 'updates:install' : 'updates:check') }, isReady ? t('现在更新') : t('检查更新'))
  drawn.replaceChildren(el('span', { class: 'text' }, el('b', {}, t('当前版本 {version}', { version: current })), words && el('small', { role: 'status', class: trouble ? 'bad' : '' }, words)), button)
}

/** 「日常」里的「更新」 */
export function updateGroup(toggle) {
  drawn = el('div', { class: 'line update' })
  requestAnimationFrame(redraw)
  toggle.addEventListener('change', redraw)
  return group(t('更新'), toggle, drawn)
}

window.desk.on('updates:changed', redraw)
