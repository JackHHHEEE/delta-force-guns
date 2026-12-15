import { CLS, CLS_COLOR, PRESETS, ROLES } from '../constants'
import { PLAYS, PLAY_DESC, PLAY_LABEL, PLAY_SETTINGS, PLAY_SUB, playOf } from '../engine/loadout'
import type { ReactNode } from 'react'
import { DIMS, DIM_LABEL, type HitDist, type HitMode, type Settings } from '../types'

interface Props {
  s: Settings
  set: (patch: Partial<Settings>) => void
  reset: () => void
}

const HIT: [HitMode, string][] = [
  ['chest', '纯打胸口'],
  ['oneHead', '首发爆头'],
  ['custom', '自定义'],
]
const PARTS: [keyof HitDist, string][] = [
  ['head', '头'],
  ['upper', '上胸'],
  ['lower', '下胸/腹'],
  ['arm', '手臂'],
  ['leg', '腿'],
]
const DIM_HINT = {
  ttk: '当前距离、当前命中率下的实战 TTK，越快越高分',
  tolerance: '再拉远 20m 后 TTK 变慢得越少越高分',
  mag: '一个弹匣能打倒几个人',
  head: '首发爆头比纯打胸口快多少',
  ballistic: '枪口初速，影响远距离飞行时间',
}

function toggle(list: string[], v: string, all: string[]) {
  const cur = list.length ? list : all
  const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]
  return next.length === all.length ? [] : next
}

export default function ControlPanel({ s, set, reset }: Props) {
  const activePreset = PRESETS.find(
    (p) => p.distance === s.distance && DIMS.every((k) => p.weights[k] === s.weights[k]),
  )?.key
  const clsOn = (c: string) => !s.classes.length || s.classes.includes(c)
  const roleOn = (r: string) => !s.roles.length || s.roles.includes(r)

  return (
    <div className="grid gap-6">
      <section className="hidden lg:block">
        <h3 className="label mb-2">快捷场景</h3>
        <Presets s={s} set={set} active={activePreset} />
      </section>

      <section className="grid grid-cols-2 gap-3">
        <label className="grid gap-1">
          <span className="label">目标血量</span>
          <input type="number" id="hp" min={1} max={500} value={s.hp} onChange={(e) => set({ hp: Math.max(1, +e.target.value || 1) })} />
        </label>
        <div className="grid gap-1 content-start">
          <span className="label">护甲</span>
          <span className="h-11 flex items-center text-[15px]">无（全面战场）</span>
        </div>
      </section>

      <section>
        <h3 className="label mb-2">命中设定</h3>
        <div className="grid grid-cols-3 gap-1.5">
          {HIT.map(([k, l]) => (
            <button key={k} className="chip justify-center !px-1 text-sm" aria-pressed={s.hit === k} onClick={() => set({ hit: k })}>{l}</button>
          ))}
        </div>
        <label className="grid grid-cols-[4.5em_minmax(0,1fr)_3em] items-center gap-2 mt-3 text-[15px]">
          <span>命中率</span>
          <input type="range" min={40} max={100} step={5} value={s.acc} onChange={(e) => set({ acc: +e.target.value })} />
          <span className="num text-lg text-right">{s.acc}%</span>
        </label>
        <p className="text-xs text-mute">需要开火的发数 = 致死枪数 ÷ 命中率。一枪致死的栓狙打空一发，就要多等一个拉栓间隔。</p>
        {s.hit === 'custom' && (
          <div className="mt-3 grid gap-1.5 p-3 bg-soft border border-line">
            {PARTS.map(([k, l]) => (
              <label key={k} className="grid grid-cols-[4.5em_1fr_3em] items-center gap-2 text-sm">
                <span>{l}</span>
                <input type="range" min={0} max={100} value={s.dist[k]} onChange={(e) => set({ dist: { ...s.dist, [k]: +e.target.value } })} />
                <span className="num text-right text-base">{s.dist[k]}%</span>
              </label>
            ))}
            <p className="text-xs text-mute">按比例换算每发期望伤害，是期望值估算。</p>
          </div>
        )}
      </section>

      <section>
        <h3 className="label mb-2">枪械分类</h3>
        <div className="flex flex-wrap gap-1.5">
          {CLS.map((c) => (
            <button key={c} className="chip" aria-pressed={clsOn(c)} onClick={() => set({ classes: toggle(s.classes, c, CLS) })}>
              <span className="dot" style={{ background: CLS_COLOR[c] }} />{c}
            </button>
          ))}
        </div>
        <h3 className="label mb-2 mt-4">兵种</h3>
        <div className="flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <button key={r} className="chip" aria-pressed={roleOn(r)} onClick={() => set({ roles: toggle(s.roles, r, ROLES) })}>{r}</button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="label mb-1">权重</h3>
        <div className="grid gap-2">
          {DIMS.map((k) => (
            <label key={k} className="grid gap-0">
              <span className="flex justify-between text-[15px]">
                <span>{DIM_LABEL[k]}</span>
                <span className="num text-lg">{s.weights[k]}</span>
              </span>
              <input type="range" min={0} max={100} value={s.weights[k]} onChange={(e) => set({ weights: { ...s.weights, [k]: +e.target.value } })} />
              <span className="text-xs text-mute -mt-1">{DIM_HINT[k]}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <h3 className="label">硬性门槛</h3>
        <Threshold
          label="实战 TTK 不超过" unit="ms" value={s.maxTtk} def={400}
          onChange={(v) => set({ maxTtk: v })}
        />
        <Threshold
          label="弹匣至少" unit="发" value={s.minMag} def={30}
          onChange={(v) => set({ minMag: v })}
        />
      </section>

      <button className="btn" onClick={reset}>恢复默认设置</button>
    </div>
  )
}

type Set = (patch: Partial<Settings>) => void

/** 快捷场景：一键设好距离、权重和分类 */
export function Presets({ s, set, active }: { s: Settings; set: Set; active?: string }) {
  const cur = active ?? PRESETS.find((p) => p.distance === s.distance && DIMS.every((k) => p.weights[k] === s.weights[k]))?.key
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {PRESETS.map((p) => (
        <button
          key={p.key}
          aria-pressed={cur === p.key}
          onClick={() => set({ distance: p.distance, weights: p.weights, classes: p.classes })}
          className="chip !min-h-[56px] flex-col !items-start !justify-center !gap-0 !px-2.5 text-left"
        >
          <b className="text-[15px] leading-tight">{p.label}</b>
          <span className="text-xs opacity-75 leading-tight">{p.desc}</span>
        </button>
      ))}
    </div>
  )
}

/** 满改 / 裸枪 */
export function BuildPick({ s, set }: { s: Settings; set: Set }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="配装">
      <button className="chip justify-center !min-h-[48px] flex-col !gap-0" aria-pressed={s.build === 'full'} onClick={() => set({ build: 'full' })}>
        <b className="text-[15px] leading-tight">满改</b><span className="text-[11px] opacity-75 leading-tight">理论最强配装</span>
      </button>
      <button className="chip justify-center !min-h-[48px] flex-col !gap-0" aria-pressed={s.build === 'bare'} onClick={() => set({ build: 'bare' })}>
        <b className="text-[15px] leading-tight">裸枪</b><span className="text-[11px] opacity-75 leading-tight">只装默认配件</span>
      </button>
    </div>
  )
}

/** 打法：架枪 / 遭遇战 / 腰射。决定 TTK 算不算开镜时间、握把枪托等怎么挑 */
export function PlayToggle({ s, set }: { s: Settings; set: Set }) {
  const cur = playOf(s)
  return (
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="打法">
      {PLAYS.map((p) => (
        <button key={p} className="chip justify-center !min-h-[48px] flex-col !gap-0 !px-1" aria-pressed={cur === p} title={PLAY_DESC[p]} onClick={() => set(PLAY_SETTINGS[p])}>
          <b className="text-[15px] leading-tight">{PLAY_LABEL[p]}</b>
          <span className="text-[11px] opacity-75 leading-tight whitespace-nowrap">{PLAY_SUB[p]}</span>
        </button>
      ))}
    </div>
  )
}

/** 首页和排名页顶部共用：配装、打法、交火距离 + 一句话说明 */
export function MainBar({ s, set, hasLo, extra }: { s: Settings; set: Set; hasLo: boolean; extra?: ReactNode }) {
  const play = playOf(s)
  const full = s.build === 'full' && hasLo
  return (
    <div className="card p-3 sm:p-4 grid gap-3 lg:grid-cols-[minmax(0,15rem)_minmax(0,21rem)_minmax(0,1fr)] lg:gap-6 lg:items-end">
      <div className="grid gap-1">
        <span className="label">配装</span>
        <BuildPick s={s} set={set} />
      </div>
      <div className="grid gap-1">
        <span className="label">打法</span>
        <PlayToggle s={s} set={set} />
      </div>
      <label className="grid gap-1">
        <span className="flex items-end justify-between">
          <span className="label">交火距离</span>
          <span className="num text-2xl leading-none">{s.distance}<small className="text-sm text-mute ml-0.5">m</small></span>
        </span>
        <input type="range" min={0} max={100} value={s.distance} aria-label="交火距离" onChange={(e) => set({ distance: +e.target.value })} />
      </label>
      <p className="text-xs text-mute lg:col-span-3 -mt-1 leading-relaxed">
        {PLAY_DESC[play]}。{full ? '满改 = 每把枪挑当前条件下综合分最高的一套配装。' : '裸枪 = 只装默认配件。'}
        {extra}
      </p>
    </div>
  )
}

function Threshold({ label, unit, value, def, onChange }: {
  label: string; unit: string; value: number | null; def: number; onChange: (v: number | null) => void
}) {
  const on = value != null
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
      <label className="flex items-center gap-2 text-[15px] min-h-[44px] cursor-pointer">
        <input type="checkbox" className="w-5 h-5 accent-[#f0532d]" checked={on} onChange={(e) => onChange(e.target.checked ? def : null)} />
        {label}
      </label>
      <input type="number" aria-label={label} disabled={!on} value={value ?? def} onChange={(e) => onChange(Math.max(0, +e.target.value || 0))} className="disabled:opacity-40" />
      <span className="text-sm text-mute">{unit}</span>
    </div>
  )
}
