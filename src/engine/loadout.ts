import { MEET_KEY, type Aim, type BuildMode, type BuildPart, type Cand, type FileVariant, type Loadouts, type LoadoutsFile, type MeetKey, type Play, type Settings, type Side, type Variant, type Weapon } from '../types'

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

export const AIM_LABEL: Record<Aim, string> = { ads: '开镜', hip: '腰射' }
export const PLAYS: Play[] = ['hold', 'meet', 'hip']
export const PLAY_LABEL: Record<Play, string> = { hold: '架枪', meet: '遭遇战', hip: '腰射' }
export const PLAY_SUB: Record<Play, string> = { hold: '已开镜等人', meet: '先开镜再打', hip: '不开镜直接打' }
/** 每种打法：TTK 算不算开镜时间、握把枪托等怎么挑 */
export const PLAY_DESC: Record<Play, string> = {
  hold: '架枪：已经开好镜等人，TTK 不算开镜时间；握把、枪托等堆后坐力控制和据枪稳定性',
  meet: '遭遇战：突然遇敌先开镜再打，TTK 加上这套配装的开镜时间；握把、枪托等先挑开镜最快的',
  hip: '腰射：不开镜直接打，TTK 不算开镜时间；握把、枪托等堆腰际射击精度和操控速度。腰射散布大，可以把命中率调低一些',
}
/** 每种打法对应的内部设置 */
export const PLAY_SETTINGS: Record<Play, Pick<Settings, 'aim' | 'scene'>> = {
  hold: { aim: 'ads', scene: 'hold' },
  meet: { aim: 'ads', scene: 'meet' },
  hip: { aim: 'hip', scene: 'hold' },
}
export const playOf = (s: Pick<Settings, 'aim' | 'scene'>): Play => (s.scene === 'meet' ? 'meet' : s.aim === 'hip' ? 'hip' : 'hold')
export const AIM_DESC: Record<Aim, string> = {
  ads: '后坐力控制、据枪稳定性各算 1 份，操控速度（影响开镜速度）算半份，腰射精度不算',
  hip: '腰际射击精度、操控速度各算 1 份，后坐力控制算半份，据枪稳定性不算',
}
/**
 * 面板属性 [射程, 后坐力控制, 腰际射击精度, 操控速度, 据枪稳定性] 的权重，与 scripts/build_loadouts.py 的 AIMS 一致。
 * 多出的 0.01 只用来在同分时分先后。
 */
const AIM_WEIGHTS: Record<Aim, number[]> = {
  ads: [0, 1.01, 0, 0.51, 1],
  hip: [0, 0.51, 1.01, 1, 0],
}
/** 综合分相同时按这个挑：当前偏好下的面板加权分 */
export const aimScore = (v: Variant, aim: Aim) => v.panel.reduce((a, x, i) => a + x * AIM_WEIGHTS[aim][i], 0)

/** 不影响 TTK 的配件怎么挑（一句话） */
export function panelRule(play: Play): string {
  if (play === 'meet') return `先挑开镜最快的，开镜一样快再按开镜偏好挑（${AIM_DESC.ads}）`
  return play === 'hip' ? `按腰射偏好挑：${AIM_DESC.hip}` : `按开镜偏好挑：${AIM_DESC.ads}`
}
/** 配法概括里“另 N 种 × 配件”的叫法 */
export const panelKind = (play: Play) => ({ hold: '稳定向', meet: '快开镜向', hip: '腰射向' })[play]

/** 原始文件里一套配装在某种挑法下的配法（遭遇战挑法可能只写了另一种挑法的名字）；旧数据没有遭遇战挑法时退回 fallback */
export function sideOf(v: FileVariant, key: Aim | MeetKey, fallback: Aim): Side {
  let x: Side | Aim | MeetKey | undefined = v[key]
  for (let i = 0; typeof x === 'string' && i < 3; i++) x = v[x]
  return typeof x === 'object' && x ? x : v[fallback]
}

/**
 * 把原始文件按偏好展开成每把枪一组候选配装。
 * 遭遇战（meet）用遭遇战挑法：先让开镜最快，开镜一样快再按偏好；只为遭遇战保留的取舍（meet = 1）架枪时不参与。
 */
export function forAim(f: LoadoutsFile, aim: Aim, meet = false): Loadouts {
  const weapons: Loadouts['weapons'] = {}
  for (const [id, e] of Object.entries(f.weapons)) {
    weapons[id] = {
      bare: e.bare,
      variants: e.variants.filter((v) => meet || !v.meet).map((v) => ({ stats: v.stats, ...sideOf(v, meet ? MEET_KEY[aim] : aim, aim) })),
    }
  }
  return { meta: f.meta, items: f.items, weapons }
}

/** 把一套配装算出的参数套到武器上；名称、分类、兵种不变。遭遇战（meet）时带上这套的开镜时间 */
export function applyVariant(w: Weapon, v: Variant, bare: Variant, meet = false): Weapon {
  const { mode, ...st } = v.stats
  const modeChanged = mode !== bare.stats.mode && v.stats.mech.type === 'normal'
  const mechText = mechLabel(v, modeChanged ? MODE_TEXT[mode ?? ''] ?? '常规' : w.mechText)
  return { ...w, ...st, mechText, ...(meet && v.adsMs != null ? { preMs: v.adsMs } : {}) }
}

/** 一把枪参与计算的候选：满改 = 全部候选配装，裸枪 = 默认配件一套。没有配装数据（导入的数据）就用原始参数。 */
export function candidatesOf(w: Weapon, lo: Loadouts | null, mode: BuildMode, aim: Aim = 'ads', meet = false): { cand: Cand; v: Variant | null }[] {
  const e = lo?.weapons[w.id]
  if (!e) return [{ cand: { w, panel: 0 }, v: null }]
  const list = mode === 'bare' || !e.variants.length ? [e.bare] : e.variants
  return list.map((v) => ({ cand: { w: applyVariant(w, v, e.bare, meet), panel: aimScore(v, aim) }, v }))
}

export function buildCands(weapons: Weapon[], lo: Loadouts | null, mode: BuildMode, aim: Aim = 'ads', meet = false): Cand[][] {
  return weapons.map((w) => candidatesOf(w, lo, mode, aim, meet).map((c) => c.cand))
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
