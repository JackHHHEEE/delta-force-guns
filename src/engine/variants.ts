import type { Settings, Weapon } from '../types'
import { computeTtk } from './ttk'

/**
 * 详情页只列取舍明显不同的几套满改，差不多的合并掉（排名仍用全部配装）。
 * “差不多”：b 能被 a 代替——0~100m 每个距离 a 的实战 TTK 都不比 b 慢超过 max(25ms, 6%)，
 * 射程差 2m（远处 5%）以内不算（衰减分界挪一两米看不出来），a 的弹匣也不少于 b 的 80%。
 * TTK 按当前打法（遭遇战含开镜时间）、命中方式、血量和命中率算。
 */
export const SAME_MS = 25
export const SAME_PCT = 0.06
const SAME_MAG = 0.8
const MAX_D = 100
const SLACK = (d: number) => Math.round(Math.max(2, 0.05 * d))

function curve(w: Weapon, s: Settings): number[] {
  const out: number[] = []
  for (let d = 0; d <= MAX_D + 5; d++) {
    const t = computeTtk(w, d, s.hp, s.hit, s.dist, s.acc)
    out.push(t.noKill ? Infinity : t.total)
  }
  return out
}

interface Feat { mag: number; t: number[] }

/** a 能否代替 b */
function covers(a: Feat, b: Feat): boolean {
  if (a.mag < b.mag * SAME_MAG) return false
  for (let d = 0; d <= MAX_D; d++) {
    const r = SLACK(d)
    let tb = -Infinity
    for (let k = Math.max(0, d - r); k <= d + r; k++) tb = Math.max(tb, b.t[k])
    if (a.t[d] > tb + Math.max(SAME_MS, SAME_PCT * tb)) return false
  }
  return true
}

/**
 * 从一把枪的全部候选里挑出要列的几套（下标），当前选中的那套一定在里面、排第一。
 * 其余先看在多少个距离上 TTK 最快，再看弹匣大、平均 TTK 快；依次加入，能被已选的代替就跳过。
 */
export function distinctVariants(ws: Weapon[], pick: number, s: Settings): number[] {
  if (ws.length <= 1) return ws.map((_, i) => i)
  const f: Feat[] = ws.map((w) => ({ mag: w.mag ?? Infinity, t: curve(w, s) }))
  const wins = ws.map(() => 0)
  for (let d = 0; d <= MAX_D; d++) {
    const best = Math.min(...f.map((x) => x.t[d]))
    if (best < Infinity) f.forEach((x, i) => { if (x.t[d] <= best + 1e-6) wins[i]++ })
  }
  const mean = f.map((x) => x.t.slice(0, MAX_D + 1).reduce((a, y) => a + Math.min(y, 5000), 0))
  const order = ws.map((_, i) => i).filter((i) => i !== pick)
    .sort((a, b) => wins[b] - wins[a] || f[b].mag - f[a].mag || mean[a] - mean[b])
  let keep = [pick]
  for (const i of order) if (!keep.some((k) => covers(f[k], f[i]))) keep.push(i)
  // 后加入的可能反过来能代替先加入的（如同样快、弹匣更大），再清一遍；选中的那套不动
  for (const i of [...keep].reverse()) {
    if (i !== pick && keep.some((k) => k !== i && covers(f[k], f[i]))) keep = keep.filter((k) => k !== i)
  }
  return keep
}

/** 满伤距离：第一段衰减的终点（R93 这类数据开头有一段 0~0m 的，跳过） */
export const reachOf = (w: Weapon) => w.falloff.find((f) => f.to != null && f.to > 0)?.to ?? w.range

/** 特征：取值、越大越好还是越小越好、算“一样”的差距、算“明显不同”的差距 */
interface Trait { name: string; val: (w: Weapon, ads: number | null) => number | null; hi: boolean; same: (best: number) => number; sig: (lo: number, hi: number) => boolean }

const TRAITS: Trait[] = [
  { name: '射程远', val: (w) => reachOf(w), hi: true, same: (b) => b * 0.02, sig: (lo, hi) => hi > lo * 1.03 },
  { name: '射速快', val: (w) => w.rpm, hi: true, same: (b) => b * 0.01, sig: (lo, hi) => hi > lo * 1.03 },
  { name: '开镜快', val: (_, ads) => ads, hi: false, same: () => 5, sig: (lo, hi) => hi - lo >= 15 },
  { name: '弹匣大', val: (w) => w.mag, hi: true, same: () => 0, sig: (lo, hi) => hi >= lo * 1.2 },
  { name: '扳机快', val: (w) => w.triggerMs, hi: false, same: () => 1, sig: (lo, hi) => hi - lo >= 5 },
  { name: '爆头高', val: (w) => w.mult.head, hi: true, same: () => 0.01, sig: (lo, hi) => hi - lo >= 0.05 },
  { name: '初速高', val: (w) => w.vel, hi: true, same: (b) => b * 0.02, sig: (lo, hi) => hi > lo * 1.05 },
]

/** 每套在这几套里最突出的特征 */
function traitsOf(idx: number[], ws: Weapon[], ads: (number | null)[]): Map<number, { unique: string[]; shared: string[] }> {
  const out = new Map(idx.map((i) => [i, { unique: [] as string[], shared: [] as string[] }]))
  for (const tr of TRAITS) {
    const vals = idx.map((i) => tr.val(ws[i], ads[i]))
    if (vals.some((v) => v == null)) continue
    const v = vals as number[]
    const lo = Math.min(...v), hi = Math.max(...v)
    if (!tr.sig(lo, hi)) continue
    const best = tr.hi ? hi : lo
    const top = idx.filter((_, k) => Math.abs(v[k] - best) <= tr.same(best) + 1e-9)
    for (const i of top) out.get(i)![top.length === 1 ? 'unique' : 'shared'].push(tr.name)
  }
  return out
}

/** 初速常和射程一起变（同一根枪管），不单独拿来起名，只在重名时用来区分 */
const FALLBACK = new Set(['初速高'])
/** 重名时在重名的几套之间再比，用“较”字区分 */
const MILD: Record<string, string> = {
  射程远: '射程较远', 射速快: '射速较快', 开镜快: '开镜较快', 弹匣大: '弹匣较大', 扳机快: '扳机较快', 爆头高: '爆头较高', 初速高: '初速较高',
}

function names(t: { unique: string[]; shared: string[] }, fallback = false): string[] {
  const pick = (l: string[]) => (fallback ? l : l.filter((x) => !FALLBACK.has(x)))
  const u = pick(t.unique)
  return (u.length ? u : pick(t.shared)).slice(0, 2)
}

/**
 * 给要列的几套起名：用它在这几套里最突出的特征（最多两个，如“射程远”“开镜快 · 弹匣大”），
 * 只此一家的特征优先；哪项都不突出叫“均衡”。重名时在重名的几套之间再比，如“射程较远”。
 * ads 只在遭遇战传（架枪、腰射的 TTK 不算开镜时间，不拿它起名）。
 */
export function variantLabels(idx: number[], ws: Weapon[], ads: (number | null)[]): Map<number, string> {
  const all = traitsOf(idx, ws, ads)
  const labels = new Map(idx.map((i) => [i, names(all.get(i)!).join(' · ')]))
  const groups = new Map<string, number[]>()
  for (const i of idx) groups.set(labels.get(i)!, [...(groups.get(labels.get(i)!) ?? []), i])
  for (const [label, g] of groups) {
    if (g.length < 2) continue
    const sub = traitsOf(g, ws, ads)
    g.forEach((i, k) => {
      const extra = names(sub.get(i)!, true).find((x) => !label.includes(x))
      const mild = extra ? MILD[extra] : null
      labels.set(i, mild ? (label ? `${label} · ${mild}` : mild) : `${label || '均衡'} ${k + 1}`)
    })
  }
  for (const i of idx) if (!labels.get(i)) labels.set(i, '均衡')
  return labels
}
