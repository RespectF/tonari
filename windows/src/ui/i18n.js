import { LANGUAGES, language, msg, roomy, setLanguage, t } from '../core/lang.js'

export { language, msg, roomy, t }

/** 语言下拉框：各语言用自己的名字，不翻译 */
export const languageChoices = () => [[t('跟随系统'), 'auto'], ...LANGUAGES.map(([id, name]) => [name, id])]

const redraws = []
/** 换了语言后要重画的事 */
export const onLanguage = (redraw) => { redraws.push(redraw) }

function use({ id, table }) {
  setLanguage(id, table)
  document.documentElement.lang = id
}

// 先拿到文字表，页面其他部分才开始画
use(await window.desk.call('language'))
window.desk.on('language', (next) => { use(next); redraws.forEach((redraw) => redraw()) })
