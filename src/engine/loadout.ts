import type { BuildMode, BuildPart, Cand, Loadouts, Variant, Weapon } from '../types'

export const MODE_TEXT: Record<string, string> = { Auto: '全自动', Single: '半自动', Burst: '连发' }

/** 射击机制的文字说明，格式与数据表一致 */
export function mechLabel(v: Variant, fallback: string): string {
  const m = v.stats.mech
  const r = Math.round
  if (m.type === 'burst') return `${m.size}连发(内射速${r(m.innerRpm)}RPM,间隔${r(m.gapMs)}ms)`
  if (m.type === 'firstShots') return `前${m.count}发${r(m.rpm)}RPM,后续${r(m.laterRpm)}RPM`
  if (m.type === 'scaled') return `逐发变速(持续约${r(v.stats.rpm / m.sustained)}RPM)`
  return fallback
}

/** 面板属性总和（不含射程）：后坐力控制 + 腰际射击精度 + 操控速度 + 据枪稳定性 */
export const panelSum = (v: Variant) => v.panel.slice(1).reduce((a, b) => a + b, 0)

/** 把一套配装算出的参数套到武器上；名称、分类、兵种不变 */
export function applyVariant(w: Weapon, v: Variant, bare: Variant): Weapon {
  const { mode, ...st } = v.stats
  const modeChanged = mode !== bare.stats.mode && v.stats.mech.type === 'normal'
  const mechText = mechLabel(v, modeChanged ? MODE_TEXT[mode ?? ''] ?? '常规' : w.mechText)
  return { ...w, ...st, mechText }
}

/** 一把枪参与计算的候选：满改 = 全部候选配装，裸枪 = 默认配件一套。没有配装数据（导入的数据）就用原始参数。 */
export function candidatesOf(w: Weapon, lo: Loadouts | null, mode: BuildMode): { cand: Cand; v: Variant | null }[] {
  const e = lo?.weapons[w.id]
  if (!e) return [{ cand: { w, panel: 0 }, v: null }]
  const list = mode === 'bare' || !e.variants.length ? [e.bare] : e.variants
  return list.map((v) => ({ cand: { w: applyVariant(w, v, e.bare), panel: panelSum(v) }, v }))
}

export function buildCands(weapons: Weapon[], lo: Loadouts | null, mode: BuildMode): Cand[][] {
  return weapons.map((w) => candidatesOf(w, lo, mode).map((c) => c.cand))
}

/** 同一配件装在多个槽位（如导轨护片）合并成一行；先列影响 TTK 的，再列只加面板的 */
export function groupBuild(build: BuildPart[]) {
  const rows = new Map<string, { slots: string[]; id: string; ttk: boolean; tune?: string }>()
  for (const [slot, id, ttk, tune] of build) {
    const k = `${id}|${tune ?? ''}`
    const r = rows.get(k)
    if (r) r.slots.push(slot)
    else rows.set(k, { slots: [slot], id, ttk: ttk === 1, tune })
  }
  return [...rows.values()].sort((a, b) => Number(b.ttk) - Number(a.ttk))
}
