import { CLS, CLS_COLOR, PRESETS, ROLES } from '../constants'
import { AIM_DESC, SCENE_DESC, panelRule } from '../engine/loadout'
import { DIMS, DIM_LABEL, type HitDist, type HitMode, type Settings } from '../types'

interface Props {
  s: Settings
  set: (patch: Partial<Settings>) => void
  reset: () => void
}

const HIT: [HitMode, string][] = [
  ['chest', '纯打胸口'],
  ['oneHead', '首发爆头'],
  ['custom', '自定义部位'],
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
      <section>
        <h3 className="label mb-2">配装</h3>
        <BuildToggle s={s} set={set} />
        <p className="text-xs text-mute mt-1.5">
          {s.build === 'full'
            ? `满改：每把枪在候选配装里挑当前条件下综合分最高的一套（射程、射速、弹匣、初速、开镜速度等按 dfttk 公式算）。握把、护木片、枪托这些不影响射击参数的配件${panelRule(s.aim, s.scene === 'meet')}。`
            : '裸枪：只装默认配件。'}
          {' '}{SCENE_DESC[s.scene]}。
        </p>
      </section>

      <section>
        <h3 className="label mb-2">快捷场景</h3>
        <div className="grid grid-cols-3 gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              aria-pressed={activePreset === p.key}
              onClick={() => set({ distance: p.distance, weights: p.weights, classes: p.classes })}
              className="chip !min-h-[64px] flex-col !items-start !gap-0 !px-2.5 text-left"
            >
              <b className="text-[15px]">{p.label}</b>
              <span className="text-xs opacity-75 leading-tight">{p.desc}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-end justify-between">
          <label htmlFor="dist" className="label">交火距离</label>
          <span className="num text-3xl leading-none">{s.distance}<small className="text-base text-mute ml-0.5">m</small></span>
        </div>
        <input id="dist" type="range" min={0} max={100} value={s.distance} onChange={(e) => set({ distance: +e.target.value })} />
        <div className="flex justify-between text-xs text-mute num"><span>0m</span><span>50m</span><span>100m</span></div>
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
        <div className="grid grid-cols-3 gap-2">
          {HIT.map(([k, l]) => (
            <button key={k} className="chip justify-center" aria-pressed={s.hit === k} onClick={() => set({ hit: k })}>{l}</button>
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

/** 满改 / 裸枪，满改时再选配件偏好：开镜 / 腰射 */
export function BuildToggle({ s, set, compact }: { s: Settings; set: (patch: Partial<Settings>) => void; compact?: boolean }) {
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="配装">
        <button className="chip justify-center" aria-pressed={s.build === 'full'} onClick={() => set({ build: 'full' })}>{compact ? '满改' : '满改（理论最强）'}</button>
        <button className="chip justify-center" aria-pressed={s.build === 'bare'} onClick={() => set({ build: 'bare' })}>裸枪</button>
      </div>
      {s.build === 'full' && <AimToggle s={s} set={set} />}
      <SceneToggle s={s} set={set} />
    </div>
  )
}

/** 架枪 / 遭遇战：遭遇战的 TTK 加上开镜时间 */
export function SceneToggle({ s, set }: { s: Settings; set: (patch: Partial<Settings>) => void }) {
  return (
    <div className="grid grid-cols-[auto_1fr_1fr] gap-2 items-center" role="group" aria-label="交战场景">
      <span className="text-sm text-mute">交战场景</span>
      <button className="chip justify-center !min-h-[36px] text-sm" aria-pressed={s.scene !== 'meet'} title={SCENE_DESC.hold} onClick={() => set({ scene: 'hold' })}>架枪</button>
      <button className="chip justify-center !min-h-[36px] text-sm" aria-pressed={s.scene === 'meet'} title={SCENE_DESC.meet} onClick={() => set({ scene: 'meet' })}>遭遇战 +开镜</button>
    </div>
  )
}

export function AimToggle({ s, set }: { s: Settings; set: (patch: Partial<Settings>) => void }) {
  return (
    <div className="grid grid-cols-[auto_1fr_1fr] gap-2 items-center" role="group" aria-label="配件偏好">
      <span className="text-sm text-mute">配件偏好</span>
      <button className="chip justify-center !min-h-[36px] text-sm" aria-pressed={s.aim === 'ads'} title={AIM_DESC.ads} onClick={() => set({ aim: 'ads' })}>开镜优先</button>
      <button className="chip justify-center !min-h-[36px] text-sm" aria-pressed={s.aim === 'hip'} title={AIM_DESC.hip} onClick={() => set({ aim: 'hip' })}>腰射优先</button>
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
