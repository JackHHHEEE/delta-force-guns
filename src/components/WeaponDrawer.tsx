import { useEffect, useMemo, useState } from 'react'
import { CLS_COLOR, fx, ms } from '../constants'
import { computeTtk, pelletsHit, rateAt, ttkCurve } from '../engine/ttk'
import type { Cand, Loadouts, Settings, Variant, Weapon } from '../types'
import { PLAY_LABEL, panelRule, playOf } from '../engine/loadout'
import type { Play } from '../types'
import { PlayToggle } from './ControlPanel'
import { distinctVariants, reachOf, SAME_PCT, variantLabels } from '../engine/variants'
import { Breakdown } from './TopCards'
import { TtkFormula } from './Formula'
import { TtkChart } from './Charts'
import Attachments from './Attachments'
import { BuildList, FeelTable, PanelBars } from './Build'

export interface Choice {
  cand: Cand
  v: Variant | null
}

interface Props {
  /** 当前模式下这把枪的全部候选（满改 = 多套配装，裸枪 = 一套） */
  list: Choice[]
  /** 当前条件下综合分最高的那一套 */
  pick: number
  bare: Choice
  lo: Loadouts | null
  s: Settings
  set: (patch: Partial<Settings>) => void
  inCompare: boolean
  toggleCompare: () => void
  onClose: () => void
}

/** 各打法下“理论最强”配法的代价 */
const TRADEOFF: Record<Play, string> = {
  hold: '腰射精度、操控速度会下降，开镜变慢',
  meet: '先保开镜最快，后坐力控制、据枪稳定性可能下降',
  hip: '后坐力控制、据枪稳定性会下降',
}

const PARTS: [keyof Weapon['mult'], string][] = [
  ['head', '头部'], ['upper', '上胸'], ['lower', '下胸/腹'], ['arm', '手臂'], ['leg', '腿部'],
]

export default function WeaponDrawer({ list, pick, bare, lo, s, set, inCompare, toggleCompare, onClose }: Props) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', k)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const id = list[0].cand.w.id
  const [view, setView] = useState(pick)
  useEffect(() => setView(pick), [id, pick])
  const play = playOf(s)
  // 只列取舍明显不同的几套（差不多的合并），按特点起名；选中的放最前，其余按当前 TTK 从快到慢
  const tabs = useMemo(() => {
    const ws = list.map((c) => c.cand.w)
    const idx = distinctVariants(ws, pick, s)
    const names = variantLabels(idx, ws, list.map((c) => (play === 'meet' ? c.v?.adsMs ?? null : null)))
    const tt = idx.map((i) => ({ i, name: names.get(i)!, t: computeTtk(ws[i], s.distance, s.hp, s.hit, s.dist, s.acc).total }))
    return [tt[0], ...tt.slice(1).sort((a, b) => a.t - b.t)]
  }, [list, pick, s, play])
  useEffect(() => {
    if (!tabs.some((x) => x.i === view)) setView(pick)
  }, [tabs, view, pick])
  const cur = list[Math.min(view, list.length - 1)]
  const w = cur.cand.w
  const v = cur.v
  const full = s.build === 'full' && v != null && bare.v != null && lo != null

  const t = computeTtk(w, s.distance, s.hp, s.hit, s.dist, s.acc)
  const tb = computeTtk(bare.cand.w, s.distance, s.hp, s.hit, s.dist, s.acc)
  const rows = useMemo(() => {
    const a = ttkCurve(w, s.hp, 'chest', s.dist, s.acc)
    const b = ttkCurve(w, s.hp, 'oneHead', s.dist, s.acc)
    const c = s.hit === 'custom' ? ttkCurve(w, s.hp, 'custom', s.dist, s.acc) : null
    const z = full ? ttkCurve(bare.cand.w, s.hp, 'chest', s.dist, s.acc) : null
    return a.map((x, d) => ({ d, chest: x, head: b[d], ...(c ? { custom: c[d] } : {}), ...(z ? { bare: z[d] } : {}) }))
  }, [w, bare.cand.w, full, s.hp, s.dist, s.hit, s.acc])
  const series = [
    { key: 'chest', name: '纯打胸口', color: '#323b35' },
    { key: 'head', name: '首发爆头', color: '#f0532d' },
    ...(s.hit === 'custom' ? [{ key: 'custom', name: '自定义部位', color: '#4a96d4', dashed: true }] : []),
    ...(full ? [{ key: 'bare', name: '裸枪·纯打胸口', color: '#a2a7a1', dashed: true }] : []),
  ]
  const rate = rateAt(w, s.distance)
  const falloff = w.falloff.filter((f) => f.to == null || f.to > f.from)
  const hits = pelletsHit(w, s.distance)
  const maxMult = Math.max(...PARTS.map(([k]) => w.mult[k]))

  const b = bare.cand.w
  const dmgText = (x: Weapon) => `${fx(x.dmg, 2)}${x.pellets > 1 ? ` × ${x.pellets}` : ''}`
  const cmp: [string, string, string][] = [
    ['基础伤害', dmgText(b), dmgText(w)],
    ['爆头倍率', `${fx(b.mult.head, 2)}x`, `${fx(w.mult.head, 2)}x`],
    ['射速', `${fx(b.rpm, 1)} RPM`, `${fx(w.rpm, 1)} RPM`],
    ['射击机制', b.mechText, w.mechText],
    ['扳机延迟', `${fx(b.triggerMs, 1)} ms`, `${fx(w.triggerMs, 1)} ms`],
    ['一段射程', `${fx(b.range, 2)} m`, `${fx(w.range, 2)} m`],
    ['枪口初速', `${fx(b.vel, 1)} m/s`, `${fx(w.vel, 1)} m/s`],
    ['弹匣', b.mag == null ? '—' : `${b.mag} 发`, w.mag == null ? '—' : `${w.mag} 发`],
  ]
  const stats: [string, string][] = [
    ['基础伤害', `${fx(w.dmg, 2)}${w.pellets > 1 ? ` × ${w.pellets} 弹丸` : ''}`],
    ['射速', `${fx(w.rpm, 2)} RPM`],
    ['扳机延迟', `${fx(w.triggerMs, 1)} ms`],
    ['枪口初速', `${fx(w.vel, 1)} m/s`],
    ['一段射程', `${fx(w.range, 2)} m`],
    ['弹匣', w.mag == null ? '—' : `${w.mag} 发`],
    ['射击机制', w.mechText],
    ...(v?.adsMs != null ? [['开镜时间', `${v.adsMs} ms`] as [string, string]] : []),
    ['武器 ID', w.id],
  ]

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${w.name} 详情`}>
      <button className="absolute inset-0 bg-black/35 cursor-default" aria-label="关闭" onClick={onClose} />
      <div className="relative w-full max-w-[640px] h-full overflow-y-auto bg-white shadow-2xl">
        <header className="sticky top-0 z-10 bg-white border-b border-line px-5 py-4 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-black leading-tight">
              {w.name}
              <span className={`tag align-middle ml-2 ${full ? 'bg-acc text-white' : 'bg-soft text-mute'}`}>{full ? '满改' : '裸枪'} · {PLAY_LABEL[play]}</span>
            </h2>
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
                {t.noKill
                  ? <div className="text-3xl leading-none font-black text-mute">一匣打不死</div>
                  : <div className="num text-5xl leading-none text-acc">{ms(t.total)}<small className="text-lg text-mute ml-1">ms</small></div>}
                <div className="text-xs text-mute">{s.distance}m {full ? '满改' : '裸枪'} · {PLAY_LABEL[play]} · 实战 TTK{t.estimated ? '（估算）' : ''}</div>
              </div>
              <div>
                <div className="num text-5xl leading-none">{t.btk}<small className="text-lg text-mute ml-1">枪</small></div>
                <div className="text-xs text-mute">致死枪数 · 命中率 {s.acc}% 需开火 {t.shots} 发 · 衰减 {Math.round(rate * 100)}%</div>
              </div>
              {full && !t.noKill && !tb.noKill && (
                <div>
                  <div className="num text-3xl leading-none text-mute">{ms(tb.total)}<small className="text-base ml-1">ms</small></div>
                  <div className="text-xs text-mute">
                    裸枪{tb.total - t.total > 0.5 ? `，满改快 ${ms(tb.total - t.total)} ms` : tb.total - t.total < -0.5 ? `，这套慢 ${ms(t.total - tb.total)} ms` : '，TTK 一样'}
                  </div>
                </div>
              )}
            </div>
            {!t.noKill && <div className="mt-3"><Breakdown t={t} /></div>}
            <div className="mt-3"><TtkFormula w={w} t={t} s={s} adsMs={v?.adsMs ?? bare.v?.adsMs} /></div>
          </section>

          {full ? (
            <section className="grid gap-4">
              <div>
                <h3 className="font-bold">满改配装</h3>
                <div className="my-2 max-w-[420px]"><PlayToggle s={s} set={set} /></div>
                <p className="text-sm text-mute">
                  {tabs.length > 1
                    ? `差不多的配法已合并，剩 ${tabs.length} 套各有所长，按特点命名；“理论最强”是当前设置下综合分最高的那套。`
                    : list.length > 1 ? `其余 ${list.length - 1} 种配法和这套差不多或全面更差，只列这一套。` : '只有这一套对 TTK 最有利的配法。'}
                  {list.length > 1 && <span className="text-xs">（各距离实战 TTK 相差不到 {Math.round(SAME_PCT * 100)}%、弹匣少不到 20% 算差不多）</span>}
                </p>
                <p className="text-xs text-mute mt-1.5 border-l-2 border-acc pl-2">
                  “理论最强”只是数据上的极端：射速、命中率按设定打满，后坐力不影响命中；握把、枪托等按当前打法往一个方向挑（{TRADEOFF[play]}），不代表实战综合最强。
                </p>
              </div>
              {tabs.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="tablist">
                  {tabs.map(({ i, name, t: total }) => {
                    const x = list[i].cand.w
                    const v = list[i].v
                    return (
                      <button key={i} role="tab" aria-selected={i === view} aria-pressed={i === view} className="chip !min-h-[52px] flex-col !items-start !gap-0 !px-2.5" onClick={() => setView(i)}>
                        <b className="text-[14px]">{name}{i === pick && <span className={i === view ? 'text-white' : 'text-acc'}> · 理论最强</span>}</b>
                        <span className="text-xs opacity-80 num">{ms(total)}ms · 射程 {fx(reachOf(x), 1)}m · {Math.round(x.rpm)}RPM{x.mag != null ? ` · ${x.mag}发` : ''}{v && play === 'meet' ? ` · 开镜${v.adsMs}` : ''}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              <BuildList v={v!} items={lo!.items} />
              <p className="text-xs text-mute -mt-2">标“加面板”的配件不影响 TTK，{panelRule(play)}。</p>
              <div>
                <h4 className="text-sm font-bold mb-1">参数变化（裸枪 → 这套）</h4>
                <table className="w-full text-[15px]">
                  <tbody>
                    {cmp.map(([l, x, y]) => (
                      <tr key={l} className="border-b border-line">
                        <td className="py-1.5 text-sm text-mute w-[6.5em]">{l}</td>
                        <td className="py-1.5 num text-base text-mute">{x}</td>
                        <td className={`py-1.5 num text-base text-right ${x !== y ? 'text-acc font-semibold' : ''}`}>{y}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h4 className="text-sm font-bold mb-1.5">面板属性（灰 = 裸枪）</h4>
                <PanelBars v={v!} bare={bare.v!} names={lo!.meta.panel} />
              </div>
              {v!.adsMs != null && bare.v!.adsMs != null && (
                <div>
                  <h4 className="text-sm font-bold mb-1">开镜时间与后坐倍率（裸枪 → 这套，越小越好）</h4>
                  <FeelTable v={v!} bare={bare.v!} names={lo!.meta.recoil} />
                  <p className="text-xs text-mute mt-1.5">
                    按 dfttk 的属性曲线把面板分换算成实际效果：开镜时间是举镜到完全开镜的毫秒数，后坐倍率是相对裸枪的倍数。全自动连续射击看“连射”，半自动、点射、连发看“单点”。
                    面板分和实际效果不完全对应：有的配件（如部分消音器、握把）面板上加的分其实是直接乘在后坐力或开镜时间上的。
                  </p>
                </div>
              )}
              <p className="text-xs text-mute">
                瞄具按个人习惯自选，不算在内；激光、手电等战术设备开启后的属性不计。面板属性不直接参与评分，只用来挑不影响 TTK 的配件。配件属性与计算公式来自 dfttk.com。
              </p>
            </section>
          ) : (
            <section className="bg-soft border border-line p-4">
              <h3 className="font-bold">当前按裸枪计算</h3>
              <p className="text-sm text-mute mt-1 mb-3">只装默认配件。{lo && bare.v ? '切到满改可以看到这把枪理论最强的配法。' : '导入的数据没有配件属性，只能按裸枪计算。'}</p>
              {lo && bare.v && <button className="btn-acc" onClick={() => set({ build: 'full' })}>切换到满改</button>}
            </section>
          )}

          <section>
            <h3 className="font-bold mb-2">距离-TTK 曲线</h3>
            <TtkChart rows={rows} series={series} distance={s.distance} height={260} />
          </section>

          <section>
            <h3 className="font-bold mb-2">伤害衰减</h3>
            <div className="flex h-9 border border-line">
              {falloff.map((f, i) => {
                const to = Math.min(100, f.to == null ? 100 : f.to)
                if (f.from >= 100) return null
                return (
                  <div
                    key={i}
                    className="border-r-2 border-white text-[13px] num flex items-center justify-center text-white overflow-hidden whitespace-nowrap"
                    style={{ width: `${to - f.from}%`, background: `rgba(50,59,53,${0.35 + f.rate * 0.65})` }}
                    title={`${fx(f.from)}–${f.to == null ? '∞' : fx(to)}m：${Math.round(f.rate * 100)}%`}
                  >
                    {Math.round(f.rate * 100)}%
                  </div>
                )
              })}
            </div>
            <div className="flex justify-between text-xs text-mute num mt-1"><span>0m</span><span>50m</span><span>100m</span></div>
            <p className="text-sm text-mute mt-1">
              {falloff.map((f) => `${fx(f.from)}–${f.to == null ? '∞' : fx(f.to)}m ${Math.round(f.rate * 100)}%`).join(' · ')}
              {falloff.some((f, i) => i > 0 && f.rate > falloff[i - 1].rate) && '（近距离伤害反而更低，数据如此）'}
            </p>
          </section>

          <section>
            <h3 className="font-bold mb-2">部位伤害（{s.distance}m）</h3>
            <div className="grid gap-1.5">
              {PARTS.map(([k, l]) => (
                <div key={k} className="grid grid-cols-[4.5em_minmax(0,1fr)_3.5em_3.5em] items-center gap-2 text-sm">
                  <span>{l}</span>
                  <div className="h-3 bg-track"><div className={`h-full ${k === 'head' ? 'bg-acc' : 'bg-bar'}`} style={{ width: `${(w.mult[k] / maxMult) * 100}%` }} /></div>
                  <span className="num text-base text-right">{fx(w.mult[k], 2)}x</span>
                  <span className="num text-base text-right">{fx(w.dmg * rate * w.mult[k] * hits)}</span>
                </div>
              ))}
            </div>
          </section>

          <details className="group border-t border-line pt-4">
            <summary className="font-bold cursor-pointer min-h-[36px] flex items-center gap-2 list-none">
              <span className="inline-block transition-transform group-open:rotate-90">▸</span>这把枪全部可装配件
            </summary>
            <div className="mt-3"><Attachments weaponId={w.id} /></div>
          </details>

          <section>
            <h3 className="font-bold mb-2">{full ? '这套配装的' : '裸枪'}基础数据</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              {stats.map(([l, x]) => (
                <div key={l} className="border-b border-line pb-1.5">
                  <dt className="text-xs text-mute">{l}</dt>
                  <dd className="text-[15px]">{x}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}
