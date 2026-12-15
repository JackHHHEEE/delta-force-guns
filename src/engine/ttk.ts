import type { HitDist, HitMode, Tune, TtkResult, Weapon } from '../types'

const NO_TUNE: Tune = { rangeMul: 1, velMul: 1 }
const MAX_SHOTS = 300

/** 距离 d 处的伤害衰减系数；射程倍率按比例放大每一段的距离边界。段上限含端点（一段 25m 指 25m 处仍满伤）。 */
export function rateAt(w: Weapon, d: number, tune: Tune = NO_TUNE): number {
  for (const f of w.falloff) {
    const to = f.to == null ? null : f.to * tune.rangeMul
    if (to == null || d <= to) return f.rate
  }
  return w.falloff[w.falloff.length - 1]?.rate ?? 1
}

/** 第 1 发到第 n 发之间的击发耗时（ms），按射击机制逐发累计间隔 */
export function firingMs(w: Weapon, n: number): number {
  let t = 0
  const m = w.mech
  for (let i = 2; i <= n; i++) {
    if (m.type === 'firstShots') t += 60000 / (i <= m.count ? m.rpm : m.laterRpm)
    else if (m.type === 'burst') t += (i - 1) % m.size === 0 ? m.gapMs : 60000 / m.innerRpm
    else t += 60000 / w.rpm
  }
  return t
}

/**
 * 霰弹枪命中弹丸数的粗略估算：一段射程内全部命中，之后按 (一段射程 ÷ 距离)² 衰减（弹丸散布面积随距离平方增大）。
 * 表中没有散布数据，这只是估算。
 */
export function pelletsHit(w: Weapon, d: number, tune: Tune = NO_TUNE): number {
  if (w.pellets <= 1) return 1
  const r = w.range * tune.rangeMul
  return d <= r ? w.pellets : w.pellets * (r / d) ** 2
}

/** 单发对某部位的伤害；霰弹枪乘以估算命中的弹丸数 */
export function shotDamage(w: Weapon, d: number, partMult: number, tune: Tune = NO_TUNE): number {
  return w.dmg * rateAt(w, d, tune) * partMult * pelletsHit(w, d, tune)
}

export function expectedMult(w: Weapon, dist: HitDist): number {
  const total = dist.head + dist.upper + dist.lower + dist.arm + dist.leg
  if (total <= 0) return w.mult.upper
  return (
    (dist.head * w.mult.head +
      dist.upper * w.mult.upper +
      dist.lower * w.mult.lower +
      dist.arm * w.mult.arm +
      dist.leg * w.mult.leg) /
    total
  )
}

/**
 * 实战 TTK = 扳机延迟 + 击发耗时 + 子弹飞行时间
 * 击发耗时按“需要开火的发数”计算：致死枪数 ÷ 命中率（向上取整），命中率 100% 时就是致死枪数
 * - chest：每发都打上胸
 * - oneHead：第一发爆头，其余打上胸
 * - custom：按部位概率取每发期望伤害（期望值估算）
 */
export function computeTtk(
  w: Weapon,
  d: number,
  hp: number,
  hit: HitMode,
  dist: HitDist,
  tune: Tune = NO_TUNE,
  acc = 100,
): TtkResult {
  const rate = rateAt(w, d, tune)
  const body = shotDamage(w, d, w.mult.upper, tune)
  const head = shotDamage(w, d, w.mult.head, tune)
  const custom = hit === 'custom' ? shotDamage(w, d, expectedMult(w, dist), tune) : 0

  const perShot: number[] = []
  let left = hp
  while (left > 1e-9 && perShot.length < MAX_SHOTS) {
    const dmg = hit === 'custom' ? custom : hit === 'oneHead' && perShot.length === 0 ? head : body
    if (dmg <= 0) break
    perShot.push(dmg)
    left -= dmg
  }
  const btk = perShot.length
  const shots = Math.max(btk, Math.ceil((btk * 100) / Math.max(1, acc) - 1e-9))
  const fire = firingMs(w, shots)
  const travel = d > 0 ? (d / (w.vel * tune.velMul)) * 1000 : 0
  return {
    btk,
    shots,
    perShot,
    triggerMs: w.triggerMs,
    firingMs: fire,
    travelMs: travel,
    total: w.triggerMs + fire + travel,
    rate,
    estimated: hit === 'custom' || w.pellets > 1,
  }
}

/** 0~maxD 米每隔 step 米的实战 TTK 曲线 */
export function ttkCurve(
  w: Weapon,
  hp: number,
  hit: HitMode,
  dist: HitDist,
  tune: Tune = NO_TUNE,
  acc = 100,
  maxD = 100,
  step = 1,
): number[] {
  const out: number[] = []
  for (let d = 0; d <= maxD; d += step) out.push(Math.round(computeTtk(w, d, hp, hit, dist, tune, acc).total))
  return out
}
