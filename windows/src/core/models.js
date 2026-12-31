/** 接口给的模型多的上百个，列表先放这么多，打字能把后面的找出来 */
export const MOST_SHOWN = 60

/**
 * 模型框下面该列哪些。框里已经是其中一个的全名，就当你想换一个，全列出来；
 * 正打着字才按打的筛，筛不到也全列，免得以为只有这几个
 */
export function modelsToShow(names, typed) {
  const wanted = typed.trim().toLowerCase()
  const isPicked = names.some((name) => name.toLowerCase() === wanted)
  const found = wanted && !isPicked ? names.filter((name) => name.toLowerCase().includes(wanted)) : names
  return (found.length ? found : names).slice(0, MOST_SHOWN)
}
