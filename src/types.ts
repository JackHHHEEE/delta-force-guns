export type Mech =
  | { type: 'normal' }
  | { type: 'burst'; size: number; innerRpm: number; gapMs: number }
  | { type: 'firstShots'; count: number; rpm: number; laterRpm: number }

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
}

export interface Dataset {
  meta: { source: string; mode: string; hp: number; count: number }
  weapons: Weapon[]
}

export type HitMode = 'chest' | 'oneHead' | 'custom'
export type HitDist = Mult // 各部位命中概率（%）

/** 手动模拟改装：射程倍率放大衰减段距离，初速倍率影响飞行时间 */
export interface Tune {
  rangeMul: number
  velMul: number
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
}

export interface TtkResult {
  btk: number // 需要命中的发数
  shots: number // 按命中率需要开火的发数
  perShot: number[] // 每发造成的伤害
  triggerMs: number
  firingMs: number
  travelMs: number
  total: number
  rate: number
  estimated: boolean // 自定义概率 / 霰弹枪按期望或全弹丸估算
}

export interface Ranked {
  id: string
  score: number
  sub: Record<Dim, number>
  ttk: TtkResult
  ttkHead: TtkResult
  ttkFar: TtkResult
  killsPerMag: number | null
}

export interface RankRequest {
  seq: number
  weapons: Weapon[]
  settings: Settings
  tunes: Record<string, Tune>
  curveIds: string[]
}

export interface RankResponse {
  seq: number
  ranked: Ranked[]
  excluded: number
  curves: { d: number; [id: string]: number }[]
  ms: number
}
