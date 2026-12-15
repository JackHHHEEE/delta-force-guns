export type Mech =
  | { type: 'normal' }
  | { type: 'burst'; size: number; innerRpm: number; gapMs: number }
  | { type: 'firstShots'; count: number; rpm: number; laterRpm: number }
  /** 逐发间隔倍率：第 i 发前的间隔 = 60000 / rpm × (scales[i-2] ?? sustained) */
  | { type: 'scaled'; scales: number[]; sustained: number }

export interface Falloff {
  from: number
  to: number | null
  rate: number
}

export interface Mult {
  head: number
  upper: number
  lower: number
  arm: number
  leg: number
}

export interface Weapon {
  id: string
  name: string
  cls: string
  dmg: number
  mult: Mult
  rpm: number
  triggerMs: number
  pellets: number
  vel: number
  range: number
  mechText: string
  mech: Mech
  falloff: Falloff[]
  mag: number | null
  role: string | null
  /** 遭遇战场景计入 TTK 的开镜时间（ms），取自这套配装；架枪场景或没有配装数据时没有 */
  preMs?: number
}

export interface Dataset {
  meta: { source: string; mode: string; hp: number; count: number }
  weapons: Weapon[]
}

export type HitMode = 'chest' | 'oneHead' | 'custom'
export type HitDist = Mult // 各部位命中概率（%）

/** 满改 / 裸枪：用哪一套参数参与计算 */
export type BuildMode = 'full' | 'bare'
/** 不影响 TTK 的配件按哪种玩法挑：开镜（后坐力、稳定）/ 腰射（腰射精度、操控） */
export type Aim = 'ads' | 'hip'
/** 交战场景：架枪（已开镜等人，不算开镜时间）/ 遭遇战（突然遇敌，先开镜再打） */
export type Scene = 'hold' | 'meet'
/**
 * 打法（页面上只给这三种，避免“腰射 + 先开镜”这种自相矛盾的组合）：
 * 架枪 = 开镜偏好 + 不算开镜时间；遭遇战 = 先开镜（算开镜时间，配件先求开镜快）；腰射 = 腰射偏好 + 不算开镜时间
 */
export type Play = 'hold' | 'meet' | 'hip'

/** 一套配装算出来的实战参数（scripts/build_loadouts.py 生成） */
export interface VariantStats {
  dmg: number
  mult: Mult
  rpm: number
  triggerMs: number
  mech: Mech
  pellets: number
  vel: number
  range: number
  falloff: Falloff[]
  mag: number | null
  /** 射击模式：Auto 全自动 / Single 半自动 / Burst 连发 */
  mode: string | null
}

/** [槽位, 配件 ID, 是否改变 TTK 相关属性 1/0, 调校说明?] */
export type BuildPart = [string, string, number, string?]

/** 配件手感：按 dfttk 的属性曲线算出的开镜时间和后坐力倍率 */
export interface Feel {
  /** 开镜时间（毫秒） */
  adsMs: number
  /** 后坐力倍率，相对裸枪：[连射垂直, 连射水平, 单点垂直, 单点水平]，越小越稳 */
  recoil: number[]
}

export interface Variant extends Feel {
  stats: VariantStats
  /** 面板属性：射程、后坐力控制、腰际射击精度、操控速度、据枪稳定性 */
  panel: number[]
  build: BuildPart[]
}

/** 某一种偏好下已展开的配装数据，网页其余部分都用这个 */
export interface Loadouts {
  meta: { source: string; panel: string[]; recoil?: string[]; note: string }
  /** 配件 ID → [名称, 品质] */
  items: Record<string, [string, string]>
  weapons: Record<string, { bare: Variant; variants: Variant[] }>
}

/** 一种挑法下不影响 TTK 的配件怎么配 */
export type Side = Feel & { panel: number[]; build: BuildPart[] }
/** 遭遇战挑法：先让开镜最快，开镜一样快再按开镜 / 腰射偏好 */
export type MeetKey = 'meetAds' | 'meetHip'
export const MEET_KEY: Record<Aim, MeetKey> = { ads: 'meetAds', hip: 'meetHip' }

/**
 * public/data/loadouts_mp.json 原始格式：同一套 TTK 参数下，开镜、腰射、遭遇战（两种）各有一套配法。
 * 遭遇战挑法和已有的一样时只写那一套的名字。
 */
export type FileVariant = LoadoutsFile['weapons'][string]['variants'][number]
export interface LoadoutsFile {
  meta: Loadouts['meta']
  items: Loadouts['items']
  weapons: Record<string, {
    bare: Variant
    /** meet = 1：只为遭遇战保留的开镜更快的取舍，架枪时不参与 */
    variants: ({ stats: VariantStats; meet?: 1 } & Record<Aim, Side> & Partial<Record<MeetKey, Side | Aim | MeetKey>>)[]
  }>
}

/** 参与排名的一套候选：已套用配装参数的武器 + 面板属性总和（综合分相同时取面板高的） */
export interface Cand {
  w: Weapon
  panel: number
}

export const DIMS = ['ttk', 'tolerance', 'mag', 'head', 'ballistic'] as const
export type Dim = (typeof DIMS)[number]
export type Weights = Record<Dim, number>

export const DIM_LABEL: Record<Dim, string> = {
  ttk: '实战 TTK',
  tolerance: '距离容错',
  mag: '弹匣续航',
  head: '爆头收益',
  ballistic: '弹道速度',
}

export interface Settings {
  hp: number
  distance: number
  hit: HitMode
  dist: HitDist
  /** 命中率（%）：需要开火的发数 = 致死枪数 ÷ 命中率，向上取整 */
  acc: number
  classes: string[]
  roles: string[]
  maxTtk: number | null
  minMag: number | null
  weights: Weights
  build: BuildMode
  aim: Aim
  scene: Scene
}

export interface TtkResult {
  btk: number // 需要命中的发数
  shots: number // 按命中率需要开火的发数
  perShot: number[] // 每发造成的伤害
  /** 开镜时间（遭遇战才有） */
  preMs: number
  triggerMs: number
  firingMs: number
  travelMs: number
  total: number
  rate: number
  estimated: boolean // 自定义概率 / 霰弹枪按期望或全弹丸估算
  /** 一个弹匣内打不死（需要开火的发数超过弹匣，或 300 发也打不死）：不参与排名，页面显示“一匣打不死” */
  noKill: boolean
}

export interface Ranked {
  id: string
  /** 选中的是这把枪第几套候选配装 */
  pick: number
  score: number
  sub: Record<Dim, number>
  ttk: TtkResult
  ttkHead: TtkResult
  ttkFar: TtkResult
  killsPerMag: number | null
}

export interface RankRequest {
  seq: number
  /** 每把枪的候选配装，顺序与武器列表一致 */
  cands: Cand[][]
  settings: Settings
  curveIds: string[]
}

export interface RankResponse {
  seq: number
  ranked: Ranked[]
  excluded: number
  /** 被剔除的里有几把是一个弹匣内打不死 */
  noKill: number
  /** 每把枪（含被门槛排除的）在当前条件下选用的候选序号 */
  picks: Record<string, number>
  curves: { d: number; [id: string]: number | null }[]
  ms: number
}
