import type { RankRequest, RankResponse } from '../types'
import { scoreAll } from './scorer'
import { ttkCurve } from './ttk'

export const CURVE_MAX = 100
export const TOP_N = 5

/** 排名 + Top N 与额外指定武器的 0~100m 距离-TTK 曲线。在 Web Worker 中运行。 */
export function rank(req: RankRequest): RankResponse {
  const t0 = performance.now()
  const { weapons, settings: s, tunes } = req
  const { ranked, excluded } = scoreAll(weapons, s, tunes)

  const ids = [...new Set([...ranked.slice(0, TOP_N).map((r) => r.id), ...req.curveIds])]
  const byId = new Map(weapons.map((w) => [w.id, w]))
  const series = ids.flatMap((id) => {
    const w = byId.get(id)
    return w ? [[id, ttkCurve(w, s.hp, s.hit, s.dist, tunes[id], s.acc, CURVE_MAX)] as const] : []
  })
  const curves = Array.from({ length: CURVE_MAX + 1 }, (_, d) => {
    const row: { d: number; [id: string]: number } = { d }
    for (const [id, c] of series) row[id] = c[d]
    return row
  })
  return { seq: req.seq, ranked, excluded, curves, ms: performance.now() - t0 }
}
