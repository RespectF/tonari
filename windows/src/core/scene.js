/** 节日特效每一刻长什么样，只由时间和种子决定。坐标 0 到 1，左下角是原点。 */
const EMITTING = 6
const CLIMB = 0.95
const SPARK_LIFE = 1.5
const SPARKS = 96
const HUES = [0, 0.07, 0.13, 0.55, 0.85, 0.95]

/** 同一个种子每次都一样的随机数（mulberry32） */
function dice(seed) {
  let state = seed >>> 0
  return (low, high) => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return low + ((high - low) * ((mixed ^ (mixed >>> 14)) >>> 0)) / 4294967296
  }
}

export function makeScene(show, seed) {
  const roll = dice(seed)
  const density = show.density ?? 5
  const scatter = (symbols, isRising) => (!symbols?.length ? [] : Array.from({ length: Math.floor(density * EMITTING) }, (_, index) => ({
    symbol: symbols[index % symbols.length], isRising, x: roll(0.04, 0.96), start: index / density + roll(0, 0.4), speed: isRising ? roll(0.17, 0.24) : roll(0.18, 0.3),
    sway: roll(0.01, 0.035), phase: roll(0, 6.28), spin: isRising ? 0 : roll(-1.3, 1.3), size: roll(0.045, 0.078),
  })))
  const drops = [...scatter(show.falling, false), ...scatter(show.rising, true)]
  const rockets = !show.fireworks ? [] : Array.from({ length: 9 }, (_, index) => ({
    x: roll(0.36, 0.64), drift: roll(-0.05, 0.05), top: roll(0.5, 0.68), start: (index * EMITTING) / 9, hue: HUES[index % HUES.length],
    sparks: Array.from({ length: SPARKS }, (_, spark) => ({ angle: (spark / SPARKS) * 2 * Math.PI + roll(-0.04, 0.04), speed: roll(0.1, 0.42), life: roll(0.9, SPARK_LIFE), tint: roll(-0.03, 0.03) })),
  }))
  const ends = [...drops.map((drop) => drop.start + 1.1 / drop.speed), ...rockets.map((rocket) => rocket.start + CLIMB + SPARK_LIFE)]
  return { drops, rockets, duration: Math.max(0, ...ends) }
}

const edgeFade = (y) => Math.max(0, Math.min(1, y / 0.1, (1 - y) / 0.08))

export function flakesAt(scene, time) {
  return scene.drops.flatMap((drop) => {
    const age = time - drop.start
    if (age < 0 || age > 1.1 / drop.speed) return []
    const travelled = age * drop.speed - 0.05
    const y = drop.isRising ? travelled : 1 - travelled
    return [{ symbol: drop.symbol, x: drop.x + Math.sin(age * 1.3 + drop.phase) * drop.sway, y, angle: drop.spin * age, size: drop.size, alpha: edgeFade(y) }]
  })
}

function rocketStreaks(rocket, time) {
  const age = time - rocket.start
  if (age < 0) return []
  if (age < CLIMB) {
    const at = (moment) => {
      const part = Math.max(0, Math.min(1, moment / CLIMB))
      return [rocket.x + rocket.drift * part, 0.05 + (rocket.top - 0.05) * (1 - (1 - part) ** 2)]
    }
    return [{ from: at(age - 0.12), to: at(age), hue: 0.12, width: 0.005, alpha: 0.9 }]
  }
  const since = age - CLIMB
  return rocket.sparks.flatMap((spark) => {
    if (since >= spark.life) return []
    const at = (moment) => {
      const reach = ((spark.speed * (1 - Math.exp(-2.4 * Math.max(0, moment)))) / 2.4) * 2
      return [rocket.x + rocket.drift + Math.cos(spark.angle) * reach, rocket.top + Math.sin(spark.angle) * reach - 0.07 * moment * moment]
    }
    const left = 1 - since / spark.life
    return [{ from: at(since - 0.09), to: at(since), hue: (rocket.hue + spark.tint + 1) % 1, width: 0.0022 + 0.0035 * left, alpha: Math.min(1, left * 1.6) }]
  })
}

export const streaksAt = (scene, time) => scene.rockets.flatMap((rocket) => rocketStreaks(rocket, time))
