import type { Settings, Weights } from './types'

export const CLS = ['突击步枪', '冲锋枪', '轻机枪', '射手步枪', '狙击步枪', '手枪', '霰弹枪', '特殊武器']
export const ROLES = ['突击', '工程', '支援', '侦察', '全兵种']
export const CLS_COLOR: Record<string, string> = {
  突击步枪: '#d39a2c', 冲锋枪: '#4a96d4', 轻机枪: '#8a6ad2', 射手步枪: '#3aa585',
  狙击步枪: '#d95a78', 手枪: '#8f9a90', 霰弹枪: '#b8743a', 特殊武器: '#5fb0a8',
}
/** 第 1~5 名与额外对比曲线的颜色 */
export const SERIES_COLORS = ['#f0532d', '#323b35', '#4a96d4', '#d39a2c', '#8a6ad2', '#3aa585', '#d95a78', '#8f9a90']

export interface Preset {
  key: string
  label: string
  desc: string
  distance: number
  weights: Weights
  classes: string[]
}

export const PRESETS: Preset[] = [
  {
    key: 'close', label: '贴脸冲锋', desc: '15m · 重 TTK 与续航', distance: 15,
    weights: { ttk: 70, tolerance: 5, mag: 15, head: 10, ballistic: 0 },
    classes: [],
  },
  {
    key: 'mid', label: '中距推进', desc: '35m · TTK 与距离容错均衡', distance: 35,
    weights: { ttk: 60, tolerance: 20, mag: 10, head: 10, ballistic: 0 },
    classes: CLS.filter((c) => c !== '霰弹枪'),
  },
  {
    key: 'far', label: '远距架点', desc: '65m · 重距离容错与弹道', distance: 65,
    weights: { ttk: 50, tolerance: 25, mag: 5, head: 10, ballistic: 10 },
    classes: ['突击步枪', '轻机枪', '射手步枪', '狙击步枪'],
  },
]

export const DEFAULT_SETTINGS: Settings = {
  hp: 100,
  distance: PRESETS[1].distance,
  hit: 'chest',
  acc: 75,
  dist: { head: 10, upper: 50, lower: 25, arm: 10, leg: 5 },
  classes: PRESETS[1].classes,
  roles: [],
  maxTtk: null,
  minMag: null,
  weights: PRESETS[1].weights,
  build: 'full',
  aim: 'ads',
  scene: 'hold',
}

export const ms = (x: number) => `${Math.round(x)}`
export const fx = (x: number, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toString()

export function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
export function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* 存储不可用时忽略 */
  }
}
