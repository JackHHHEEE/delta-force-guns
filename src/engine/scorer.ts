import { DIMS, type Cand, type Dim, type Ranked, type Settings, type TtkResult, type Weapon } from '../types'
import { computeTtk } from './ttk'

/** 距离容错：看把交火距离再拉远多少米后 TTK 变慢多少 */
export const TOLERANCE_STEP = 20

/** 硬性门槛：不满足的武器直接剔除；一个弹匣内打不死的也剔除 */
export function passes(w: Weapon, s: Settings, ttk: TtkResult): boolean {
  if (ttk.noKill) return false
  if (s.classes.length && !s.classes.includes(w.cls)) return false
  if (s.roles.length && !(w.role && s.roles.includes(w.role))) return false
  if (s.maxTtk != null && ttk.total > s.maxTtk) return false
  if (s.minMag != null && (w.mag == null || w.mag < s.minMag)) return false
  return true
}

const clamp = (x: number) => Math.max(0, Math.min(100, x))

interface Row {
  vi: number
  w: Weapon
  panel: number
  ttk: TtkResult
  ttkHead: TtkResult
  ttkFar: TtkResult
  killsPerMag: number | null
  headGain: number
}

function measure(c: Cand, vi: number, s: Settings): Row {
  const { w } = c
  const ttk = computeTtk(w, s.distance, s.hp, s.hit, s.dist, s.acc)
  const ttkHead = computeTtk(w, s.distance, s.hp, 'oneHead', s.dist, s.acc)
  const ttkChest = s.hit === 'chest' ? ttk : computeTtk(w, s.distance, s.hp, 'chest', s.dist, s.acc)
  const ttkFar = computeTtk(w, s.distance + TOLERANCE_STEP, s.hp, s.hit, s.dist, s.acc)
  const killsPerMag = w.mag == null ? null : w.mag / ttk.shots
  const headGain = ttkChest.total > 0 ? (ttkChest.total - ttkHead.total) / ttkChest.total : 0
  return { vi, w, panel: c.panel, ttk, ttkHead, ttkFar, killsPerMag, headGain }
}

/** 在一组候选里算出各维度的归一化基准，返回给每行打分的函数 */
function scorer(pool: Row[], s: Settings) {
  const minT = Math.min(...pool.map((r) => r.ttk.total))
  const maxK = Math.max(0, ...pool.map((r) => r.killsPerMag ?? 0))
  const maxH = Math.max(0, ...pool.map((r) => r.headGain))
  const maxV = Math.max(0, ...pool.map((r) => r.w.vel))
  const wsum = DIMS.reduce((a, k) => a + s.weights[k], 0) || 1
  return (r: Row) => {
    const sub: Record<Dim, number> = {
      ttk: clamp((100 * (minT + 1)) / (r.ttk.total + 1)),
      tolerance: clamp(((r.ttk.total + 50) / (r.ttkFar.total + 50) - 0.5) * 200),
      mag: maxK > 0 && r.killsPerMag != null ? clamp((100 * r.killsPerMag) / maxK) : 0,
      head: maxH > 0 ? clamp((100 * r.headGain) / maxH) : 0,
      ballistic: maxV > 0 ? clamp((100 * r.w.vel) / maxV) : 0,
    }
    return { sub, score: DIMS.reduce((a, k) => a + s.weights[k] * sub[k], 0) / wsum }
  }
}

/**
 * 同一把枪的两套配装：a 是否全面不差于 b（当前距离、拉远 20m、首发爆头的 TTK 都不慢，弹匣续航、初速都不低）且至少一项更好。
 * “距离容错”按快慢的比值打分，一套处处更慢但曲线更平的配装可能分更高，挑配装时先排除这种
 */
function dominates(a: Row, b: Row): boolean {
  const ka = a.killsPerMag ?? 0, kb = b.killsPerMag ?? 0
  const pairs: [number, number][] = [[b.ttk.total, a.ttk.total], [b.ttkFar.total, a.ttkFar.total], [b.ttkHead.total, a.ttkHead.total], [ka, kb], [a.w.vel, b.w.vel]]
  return pairs.every(([x, y]) => y <= x + 1e-6) && pairs.some(([x, y]) => y < x - 1e-6)
}

/** a 是否比 b 更好：分高者胜，同分取 TTK 快，再同取面板属性总和高 */
function better(a: { score: number; r: Row }, b: { score: number; r: Row }) {
  if (Math.abs(a.score - b.score) > 1e-6) return a.score > b.score
  if (Math.abs(a.r.ttk.total - b.r.ttk.total) > 1e-6) return a.r.ttk.total < b.r.ttk.total
  return a.r.panel > b.r.panel
}

/**
 * 每把枪有若干套候选配装（满改）或只有裸枪一套。先把所有候选放在一起归一化，
 * 每把枪取综合分最高的一套；再只用选中的那些重新归一化打分、排序。
 * 5 项指标（0~100，按权重加权平均）：
 * - 实战 TTK（已按命中率计入打空的子弹）：最快的一把 = 100，其余按 最快TTK ÷ 自身TTK
 * - 距离容错：TTK(d) ÷ TTK(d+20m)，1.0 记 100 分，0.5 及以下记 0 分
 * - 弹匣续航：一个弹匣能击杀的人数（弹匣 ÷ 需开火发数），最多的一把 = 100
 * - 爆头收益：第一枪爆头比纯打胸口快多少，收益最大的一把 = 100
 * - 弹道速度：枪口初速，最快的一把 = 100
 */
export function scoreAll(cands: Cand[][], s: Settings): { ranked: Ranked[]; excluded: number; noKill: number; picks: number[] } {
  const rows = cands.map((list) => list.map((c, vi) => measure(c, vi, s)))
  const ok = rows.map((list) => list.filter((r) => passes(r.w, s, r.ttk)))
  const all = ok.flat()
  const first = all.length ? scorer(all, s) : null

  const picks = rows.map((list, wi) => {
    // 被门槛排除的枪也挑一套（TTK 最快的）用来画曲线、在列表里展示
    const raw = ok[wi].length ? ok[wi] : list
    const pool = raw.filter((r) => !raw.some((o) => o !== r && dominates(o, r)))
    const rate = ok[wi].length && first ? (r: Row) => first(r).score : (r: Row) => -r.ttk.total
    let best: { score: number; r: Row } | null = null
    for (const r of pool) {
      const cur = { score: rate(r), r }
      if (!best || better(cur, best)) best = cur
    }
    return best ? best.r.vi : 0
  })

  const chosen = ok.flatMap((list, wi) => list.filter((r) => r.vi === picks[wi]))
  const final = chosen.length ? scorer(chosen, s) : null
  const ranked: Ranked[] = chosen.map((r) => {
    const { score, sub } = final!(r)
    return { id: r.w.id, pick: r.vi, score, sub, ttk: r.ttk, ttkHead: r.ttkHead, ttkFar: r.ttkFar, killsPerMag: r.killsPerMag }
  })
  ranked.sort((a, b) => b.score - a.score || a.ttk.total - b.ttk.total)
  // 被剔除的枪里，有几把是因为当前距离一个弹匣内打不死（只数分类、兵种符合的）
  const inScope = (w: Weapon) => (!s.classes.length || s.classes.includes(w.cls)) && (!s.roles.length || (!!w.role && s.roles.includes(w.role)))
  const noKill = rows.filter((list, wi) => list.length && !ok[wi].length && inScope(list[0].w) && list.every((r) => r.ttk.noKill)).length
  return { ranked, excluded: cands.length - chosen.length, noKill, picks }
}
