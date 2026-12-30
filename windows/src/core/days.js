/** `12 月 30 日 周三` */
export function diaryTitle(day) {
  const date = new Date(`${day}T12:00:00`)
  return Number.isNaN(date.getTime()) ? day : `${date.getMonth() + 1} 月 ${date.getDate()} 日 周${'日一二三四五六'[date.getDay()]}`
}
