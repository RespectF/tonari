/** 给你看的文字。原文就是简体中文；别的语言怎么查表由外面给，核心自己不管语言 */
const fill = (source, values = {}) => source.replace(/\{(\w+)\}/g, (raw, name) => (name in values ? String(values[name]) : raw))
let translate = fill

/** `next(原文, 要填的内容)` 换成当前语言 */
export const speakWith = (next) => { translate = next }
/** 用一张「原文 → 译文」的表 */
export const speakFrom = (table) => speakWith((source, values) => fill(table[source] ?? source, values))
export const t = (source, values) => translate(source, values)
/** 写在常量里、用的时候才翻的文字，先这样标出来，测试靠它找齐要翻译的原文 */
export const msg = (source) => source
