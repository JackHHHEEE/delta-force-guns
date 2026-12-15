import { DIMS, type Dim, type Ranked, type Settings, type Tune, type Weapon } from '../types'
import { computeTtk } from './ttk'

const NO_TUNE: Tune = { rangeMul: 1, velMul: 1 }
/** 距离容错：看把交火距离再拉远多少米后 TTK 变慢多少 */
export const TOLERANCE_STEP = 20

/** 硬性门槛：不满足的武器直接剔除 */
export function passes(w: Weapon, s: Settings, ttkTotal: number): boolean {
  if (s.classes.length && !s.classes.includes(w.cls)) return false
  if (s.roles.length && !(w.role && s.roles.includes(w.role))) return false
  if (s.maxTtk != null && ttkTotal > s.maxTtk) return false
  if (s.minMag != null && (w.mag == null || w.mag < s.minMag)) return false
  return true
}

const clamp = (x: number) => Math.max(0, Math.min(100, x))

/**
 * 把每把候选武器在当前距离下的 5 项指标归一化到 0~100，再按权重加权平均。
 * - 实战 TTK（已按命中率计入打空的子弹）：最快的一把 = 100，其余按 最快TTK ÷ 自身TTK
 * - 距离容错：TTK(d) ÷ TTK(d+20m)，1.0 记 100 分，0.5 及以下记 0 分
 * - 弹匣续航：一个弹匣能击杀的人数（弹匣 ÷ 致死枪数），最多的一把 = 100
 * - 爆头收益：第一枪爆头比纯打胸口快多少，收益最大的一把 = 100
 * - 弹道速度：枪口初速，最快的一把 = 100
 */
export function scoreAll(weapons: Weapon[], s: Settings, tunes: Record<string, Tune>): { ranked: Ranked[]; excluded: number } {
  const rows = weapons.map((w) => {
    const tune = tunes[w.id] ?? NO_TUNE
    const ttk = computeTtk(w, s.distance, s.hp, s.hit, s.dist, tune, s.acc)
    const ttkHead = computeTtk(w, s.distance, s.hp, 'oneHead', s.dist, tune, s.acc)
    const ttkChest = s.hit === 'chest' ? ttk : computeTtk(w, s.distance, s.hp, 'chest', s.dist, tune, s.acc)
    const ttkFar = computeTtk(w, s.distance + TOLERANCE_STEP, s.hp, s.hit, s.dist, tune, s.acc)
    const killsPerMag = w.mag == null ? null : w.mag / ttk.shots
    const headGain = ttkChest.total > 0 ? (ttkChest.total - ttkHead.total) / ttkChest.total : 0
    return { w, ttk, ttkHead, ttkFar, killsPerMag, headGain, vel: w.vel * tune.velMul }
  })
  const pool = rows.filter((r) => passes(r.w, s, r.ttk.total))

  const minT = Math.min(...pool.map((r) => r.ttk.total))
  const maxK = Math.max(0, ...pool.map((r) => r.killsPerMag ?? 0))
  const maxH = Math.max(0, ...pool.map((r) => r.headGain))
  const maxV = Math.max(0, ...pool.map((r) => r.vel))
  const wsum = DIMS.reduce((a, k) => a + s.weights[k], 0) || 1

  const ranked: Ranked[] = pool.map((r) => {
    const sub: Record<Dim, number> = {
      ttk: clamp((100 * (minT + 1)) / (r.ttk.total + 1)),
      tolerance: clamp(((r.ttk.total + 50) / (r.ttkFar.total + 50) - 0.5) * 200),
      mag: maxK > 0 && r.killsPerMag != null ? clamp((100 * r.killsPerMag) / maxK) : 0,
      head: maxH > 0 ? clamp((100 * r.headGain) / maxH) : 0,
      ballistic: maxV > 0 ? clamp((100 * r.vel) / maxV) : 0,
    }
    const score = DIMS.reduce((a, k) => a + s.weights[k] * sub[k], 0) / wsum
    return { id: r.w.id, score, sub, ttk: r.ttk, ttkHead: r.ttkHead, ttkFar: r.ttkFar, killsPerMag: r.killsPerMag }
  })
  ranked.sort((a, b) => b.score - a.score || a.ttk.total - b.ttk.total)
  return { ranked, excluded: weapons.length - pool.length }
}
