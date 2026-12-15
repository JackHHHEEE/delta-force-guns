import type { RankRequest, RankResponse, Weapon } from '../types'
import { scoreAll } from './scorer'
import { ttkCurve } from './ttk'

export const CURVE_MAX = 100
export const TOP_N = 5

/** 排名 + Top N 与额外指定武器的 0~100m 距离-TTK 曲线。在 Web Worker 中运行。 */
export function rank(req: RankRequest): RankResponse {
  const t0 = performance.now()
  const { cands, settings: s } = req
  const { ranked, excluded, noKill, picks } = scoreAll(cands, s)

  // 每把枪在当前条件下选用的那一套
  const pickOf: Record<string, number> = {}
  const chosen = new Map<string, Weapon>()
  cands.forEach((list, i) => {
    if (!list.length) return
    pickOf[list[0].w.id] = picks[i]
    chosen.set(list[0].w.id, list[picks[i]].w)
  })

  const ids = [...new Set([...ranked.slice(0, TOP_N).map((r) => r.id), ...req.curveIds])]
  const series = ids.flatMap((id) => {
    const w = chosen.get(id)
    return w ? [[id, ttkCurve(w, s.hp, s.hit, s.dist, s.acc, CURVE_MAX)] as const] : []
  })
  const curves = Array.from({ length: CURVE_MAX + 1 }, (_, d) => {
    const row: { d: number; [id: string]: number | null } = { d }
    for (const [id, c] of series) row[id] = c[d]
    return row
  })
  return { seq: req.seq, ranked, excluded, noKill, picks: pickOf, curves, ms: performance.now() - t0 }
}
