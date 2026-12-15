import type { HitDist, HitMode, TtkResult, Weapon } from '../types'

const MAX_SHOTS = 300

/**
 * 距离 d 处的伤害衰减系数。段上限含端点（一段 25m 指 25m 处仍满伤）。
 * 长度为 0 的段跳过（R93 的数据是 0~0m 满伤、0~30m 80%、30~60m 100%，即近距离伤害反而低）。
 */
export function rateAt(w: Weapon, d: number): number {
  for (const f of w.falloff) {
    if (f.to != null && f.to <= f.from) continue
    if (f.to == null || d <= f.to) return f.rate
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
    else if (m.type === 'scaled') t += (60000 / w.rpm) * (m.scales[i - 2] ?? m.sustained)
    else t += 60000 / w.rpm
  }
  return t
}

/**
 * 霰弹枪命中弹丸数的粗略估算：一段射程内全部命中，之后按 (一段射程 ÷ 距离)² 衰减（弹丸散布面积随距离平方增大）。
 * 表中没有散布数据，这只是估算。
 */
export function pelletsHit(w: Weapon, d: number): number {
  if (w.pellets <= 1) return 1
  const r = w.range
  return d <= r ? w.pellets : w.pellets * (r / d) ** 2
}

/** 单发对某部位的伤害；霰弹枪乘以估算命中的弹丸数 */
export function shotDamage(w: Weapon, d: number, partMult: number): number {
  return w.dmg * rateAt(w, d) * partMult * pelletsHit(w, d)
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
 * 实战 TTK = 扳机延迟 + 击发耗时 + 子弹飞行时间；遭遇战再加上开镜时间（w.preMs）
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
  acc = 100,
): TtkResult {
  const rate = rateAt(w, d)
  const body = shotDamage(w, d, w.mult.upper)
  const head = shotDamage(w, d, w.mult.head)
  const custom = hit === 'custom' ? shotDamage(w, d, expectedMult(w, dist)) : 0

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
  // 一个弹匣内打不死：TTK 不算换弹，超过弹匣的结果没有意义。弹匣 1 发的（复合弓）每发的装填已算在射击间隔里，不算
  const noKill = left > 1e-9 || (w.mag != null && w.mag > 1 && shots > w.mag)
  const fire = firingMs(w, shots)
  const travel = d > 0 ? (d / w.vel) * 1000 : 0
  const pre = w.preMs ?? 0
  return {
    btk,
    shots,
    perShot,
    preMs: pre,
    triggerMs: w.triggerMs,
    firingMs: fire,
    travelMs: travel,
    total: pre + w.triggerMs + fire + travel,
    rate,
    estimated: hit === 'custom' || w.pellets > 1,
    noKill,
  }
}

/** 0~maxD 米每隔 step 米的实战 TTK 曲线；一个弹匣内打不死的距离记 null（图上断开） */
export function ttkCurve(
  w: Weapon,
  hp: number,
  hit: HitMode,
  dist: HitDist,
  acc = 100,
  maxD = 100,
  step = 1,
): (number | null)[] {
  const out: (number | null)[] = []
  for (let d = 0; d <= maxD; d += step) {
    const t = computeTtk(w, d, hp, hit, dist, acc)
    out.push(t.noKill ? null : Math.round(t.total))
  }
  return out
}

export type TtkPartKey = 'pre' | 'trigger' | 'fire' | 'travel'

/**
 * 公式里显示的各项：四舍五入成整数毫秒，且加起来正好等于四舍五入后的总 TTK（最大余数法），
 * 这样页面上“a + b + c + d = 总数”永远对得上。架枪（没有开镜时间）不含 pre。
 */
export function ttkParts(t: TtkResult): { k: TtkPartKey; v: number }[] {
  const raw: [TtkPartKey, number][] = [
    ...(t.preMs > 0 ? [['pre', t.preMs] as [TtkPartKey, number]] : []),
    ['trigger', t.triggerMs],
    ['fire', t.firingMs],
    ['travel', t.travelMs],
  ]
  const out = raw.map(([k, x]) => ({ k, v: Math.floor(x + 1e-9), frac: x - Math.floor(x + 1e-9) }))
  let left = Math.round(t.total) - out.reduce((a, p) => a + p.v, 0)
  for (const p of [...out].sort((a, b) => b.frac - a.frac)) {
    if (left <= 0) break
    p.v += 1
    left -= 1
  }
  return out.map(({ k, v }) => ({ k, v }))
}

/** 击发耗时的一段：间隔 gap 毫秒 × n 个 */
export interface FireTerm {
  kind: 'normal' | 'inner' | 'gap' | 'fast' | 'later' | 'scaled'
  gap: number
  n: number
  rpm?: number
  scale?: number
}

/** 把开 shots 发的击发耗时拆成“间隔 × 个数”，用于显示算式；各段 gap × n 加起来等于 firingMs(w, shots) */
export function firingTerms(w: Weapon, shots: number): FireTerm[] {
  const n = Math.max(0, shots - 1)
  const m = w.mech
  let out: FireTerm[]
  if (m.type === 'burst') {
    const g = Math.floor(n / m.size)
    out = [{ kind: 'inner', gap: 60000 / m.innerRpm, n: n - g, rpm: m.innerRpm }, { kind: 'gap', gap: m.gapMs, n: g }]
  } else if (m.type === 'firstShots') {
    const f = Math.min(n, Math.max(0, m.count - 1))
    out = [{ kind: 'fast', gap: 60000 / m.rpm, n: f, rpm: m.rpm }, { kind: 'later', gap: 60000 / m.laterRpm, n: n - f, rpm: m.laterRpm }]
  } else if (m.type === 'scaled') {
    out = Array.from({ length: n }, (_, j) => {
      const sc = m.scales[j] ?? m.sustained
      return { kind: 'scaled' as const, gap: (60000 / w.rpm) * sc, n: 1, scale: sc }
    })
  } else out = [{ kind: 'normal', gap: 60000 / w.rpm, n, rpm: w.rpm }]
  return out.filter((x) => x.n > 0)
}
