import { useEffect, useMemo } from 'react'
import { CLS_COLOR, fx, ms } from '../constants'
import { computeTtk, pelletsHit, rateAt, ttkCurve } from '../engine/ttk'
import type { Settings, Tune, Weapon } from '../types'
import { Breakdown } from './TopCards'
import { TtkChart } from './Charts'
import Attachments from './Attachments'

interface Props {
  w: Weapon
  s: Settings
  tune: Tune
  setTune: (t: Tune) => void
  inCompare: boolean
  toggleCompare: () => void
  onClose: () => void
}

const PARTS: [keyof Weapon['mult'], string][] = [
  ['head', '头部'], ['upper', '上胸'], ['lower', '下胸/腹'], ['arm', '手臂'], ['leg', '腿部'],
]

export default function WeaponDrawer({ w, s, tune, setTune, inCompare, toggleCompare, onClose }: Props) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', k)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const t = computeTtk(w, s.distance, s.hp, s.hit, s.dist, tune, s.acc)
  const rows = useMemo(() => {
    const a = ttkCurve(w, s.hp, 'chest', s.dist, tune, s.acc)
    const b = ttkCurve(w, s.hp, 'oneHead', s.dist, tune, s.acc)
    const c = s.hit === 'custom' ? ttkCurve(w, s.hp, 'custom', s.dist, tune, s.acc) : null
    return a.map((v, d) => ({ d, chest: v, head: b[d], ...(c ? { custom: c[d] } : {}) }))
  }, [w, s.hp, s.dist, s.hit, s.acc, tune])
  const series = [
    { key: 'chest', name: '纯打胸口', color: '#323b35' },
    { key: 'head', name: '首发爆头', color: '#f0532d' },
    ...(s.hit === 'custom' ? [{ key: 'custom', name: '自定义部位', color: '#4a96d4', dashed: true }] : []),
  ]
  const tuned = tune.rangeMul !== 1 || tune.velMul !== 1
  const rate = rateAt(w, s.distance, tune)
  const hits = pelletsHit(w, s.distance, tune)
  const maxMult = Math.max(...PARTS.map(([k]) => w.mult[k]))

  const stats: [string, string][] = [
    ['基础伤害', `${w.dmg}${w.pellets > 1 ? ` × ${w.pellets} 弹丸` : ''}`],
    ['射速', `${fx(w.rpm, 2)} RPM`],
    ['扳机延迟', `${w.triggerMs} ms`],
    ['枪口初速', `${w.vel} m/s`],
    ['一段射程', `${w.range} m`],
    ['默认弹匣', w.mag == null ? '—' : `${w.mag} 发`],
    ['射击机制', w.mechText],
    ['武器 ID', w.id],
  ]

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${w.name} 详情`}>
      <button className="absolute inset-0 bg-black/35 cursor-default" aria-label="关闭" onClick={onClose} />
      <div className="relative w-full max-w-[620px] h-full overflow-y-auto bg-white shadow-2xl">
        <header className="sticky top-0 z-10 bg-white border-b border-line px-5 py-4 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-black leading-tight">{w.name}</h2>
            <p className="text-sm text-mute flex items-center gap-1.5 flex-wrap">
              <span className="dot" style={{ background: CLS_COLOR[w.cls] }} />{w.cls}{w.role && ` · ${w.role}`}
            </p>
          </div>
          <button className="btn !min-h-[40px] !px-3 text-sm" aria-pressed={inCompare} onClick={toggleCompare}>
            {inCompare ? '移出曲线对比' : '加入曲线对比'}
          </button>
          <button className="w-10 h-10 text-2xl leading-none" aria-label="关闭" onClick={onClose}>×</button>
        </header>

        <div className="p-5 grid gap-7">
          <section>
            <div className="flex gap-6 items-end flex-wrap">
              <div>
                <div className="num text-5xl leading-none text-acc">{ms(t.total)}<small className="text-lg text-mute ml-1">ms</small></div>
                <div className="text-xs text-mute">{s.distance}m 实战 TTK{t.estimated ? '（估算）' : ''}{tuned ? ' · 已模拟改装' : ''}</div>
              </div>
              <div>
                <div className="num text-5xl leading-none">{t.btk}<small className="text-lg text-mute ml-1">枪</small></div>
                <div className="text-xs text-mute">致死枪数 · 命中率 {s.acc}% 需开火 {t.shots} 发 · 衰减 {Math.round(rate * 100)}%</div>
              </div>
            </div>
            <div className="mt-3"><Breakdown t={t} /></div>
            {w.pellets > 1 && (
              <p className="text-xs text-mute mt-2">
                霰弹枪：当前距离估算命中 {fx(hits)} / {w.pellets} 颗弹丸。一段射程内按全中，之后按 (一段射程 ÷ 距离)² 粗略估算。
              </p>
            )}
          </section>

          <section>
            <h3 className="font-bold mb-2">距离-TTK 曲线</h3>
            <TtkChart rows={rows} series={series} distance={s.distance} height={260} />
          </section>

          <section>
            <h3 className="font-bold mb-2">伤害衰减</h3>
            <div className="flex h-9 border border-line">
              {w.falloff.map((f, i) => {
                const from = f.from * tune.rangeMul
                const to = Math.min(100, f.to == null ? 100 : f.to * tune.rangeMul)
                if (from >= 100) return null
                return (
                  <div
                    key={i}
                    className="border-r-2 border-white text-[13px] num flex items-center justify-center text-white overflow-hidden whitespace-nowrap"
                    style={{ width: `${to - from}%`, background: `rgba(50,59,53,${0.35 + f.rate * 0.65})` }}
                    title={`${fx(from)}–${f.to == null ? '∞' : fx(to)}m：${Math.round(f.rate * 100)}%`}
                  >
                    {Math.round(f.rate * 100)}%
                  </div>
                )
              })}
            </div>
            <div className="flex justify-between text-xs text-mute num mt-1"><span>0m</span><span>50m</span><span>100m</span></div>
            <p className="text-sm text-mute mt-1">
              {w.falloff.map((f) => `${fx(f.from * tune.rangeMul)}–${f.to == null ? '∞' : fx(f.to * tune.rangeMul)}m ${Math.round(f.rate * 100)}%`).join(' · ')}
            </p>
          </section>

          <section>
            <h3 className="font-bold mb-2">部位伤害（{s.distance}m）</h3>
            <div className="grid gap-1.5">
              {PARTS.map(([k, l]) => (
                <div key={k} className="grid grid-cols-[4.5em_minmax(0,1fr)_3.5em_3.5em] items-center gap-2 text-sm">
                  <span>{l}</span>
                  <div className="h-3 bg-track"><div className={`h-full ${k === 'head' ? 'bg-acc' : 'bg-bar'}`} style={{ width: `${(w.mult[k] / maxMult) * 100}%` }} /></div>
                  <span className="num text-base text-right">{w.mult[k]}x</span>
                  <span className="num text-base text-right">{fx(w.dmg * rate * w.mult[k] * hits)}</span>
                </div>
              ))}
            </div>
          </section>

          <Attachments weaponId={w.id} />

          <section className="bg-soft border border-line p-4">
            <h3 className="font-bold">手动模拟改装</h3>
            <p className="text-xs text-mute mb-3">上面的配件只有名称、没有属性数值，这里只能按倍率手动模拟枪管、弹药等带来的射程与初速变化；只影响这把枪的计算，会参与排名。</p>
            {([
              ['rangeMul', '射程倍率', 0.7, 1.6],
              ['velMul', '初速倍率', 0.7, 1.5],
            ] as const).map(([k, l, min, max]) => (
              <label key={k} className="grid grid-cols-[5em_minmax(0,1fr)_3.5em] items-center gap-2 text-sm">
                <span>{l}</span>
                <input type="range" min={min} max={max} step={0.05} value={tune[k]} onChange={(e) => setTune({ ...tune, [k]: +e.target.value })} />
                <span className="num text-lg text-right">{fx(tune[k], 2)}x</span>
              </label>
            ))}
            {tuned && <button className="btn mt-2 text-sm !min-h-[40px]" onClick={() => setTune({ rangeMul: 1, velMul: 1 })}>恢复裸枪</button>}
          </section>

          <section>
            <h3 className="font-bold mb-2">基础数据</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              {stats.map(([l, v]) => (
                <div key={l} className="border-b border-line pb-1.5">
                  <dt className="text-xs text-mute">{l}</dt>
                  <dd className="text-[15px]">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}
