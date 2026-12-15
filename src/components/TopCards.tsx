import { Fragment } from 'react'
import { CLS_COLOR, SERIES_COLORS, fx, ms } from '../constants'
import { ttkParts, type TtkPartKey } from '../engine/ttk'
import { DIMS, DIM_LABEL, type Loadouts, type Ranked, type TtkResult, type Variant, type Weapon } from '../types'
import { BuildLine } from './Build'

interface Props {
  top: Ranked[]
  /** 每把枪当前选用的那一套（已套用配装参数） */
  byId: Map<string, Weapon>
  variantOf: (id: string) => Variant | null
  items: Loadouts['items'] | null
  full: boolean
  /** 不影响 TTK 的配件叫法（开镜向 / 腰射向 / 快开镜向） */
  kind: string
  distance: number
  open: (id: string) => void
}

const PART: Record<TtkPartKey, { l: string; c: string }> = {
  pre: { l: '开镜', c: '#4a96d4' },
  trigger: { l: '扳机延迟', c: '#a2a7a1' },
  fire: { l: '击发', c: '#323b35' },
  travel: { l: '飞行', c: '#f0532d' },
}

/** TTK 构成条 + 代入数字的算式：开镜 + 扳机延迟 + 击发（N 发）+ 飞行 = 总数 */
export function Breakdown({ t }: { t: TtkResult }) {
  const parts = ttkParts(t)
  const total = t.total || 1
  return (
    <div>
      <div className="flex h-2.5 bg-track overflow-hidden">
        {parts.map((p) => p.v > 0 && <span key={p.k} style={{ width: `${(p.v / total) * 100}%`, background: PART[p.k].c }} />)}
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-mute mt-1" aria-label="实战 TTK 算式">
        {parts.map((p, i) => (
          <Fragment key={p.k}>
            {i > 0 && <span aria-hidden>+</span>}
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <i className="dot" style={{ background: PART[p.k].c }} />{PART[p.k].l} <b className="num text-sm text-ink font-semibold">{p.v}</b>
              {p.k === 'fire' && <span>（{t.shots} 发）</span>}
            </span>
          </Fragment>
        ))}
        <span className="whitespace-nowrap">= <b className="num text-sm text-acc font-semibold">{ms(t.total)}</b> ms</span>
      </p>
    </div>
  )
}

export default function TopCards({ top, byId, variantOf, items, full, kind, distance, open }: Props) {
  if (!top.length)
    return <div className="card p-8 text-center text-mute">没有武器满足当前门槛，放宽分类、兵种或硬性门槛试试。</div>

  return (
    <ol className="grid gap-3">
      {top.map((r, i) => {
        const w = byId.get(r.id)!
        const v = variantOf(r.id)
        const t = r.ttk
        const stats: [string, string][] = [
          ['单发伤害', fx(t.perShot[0] ?? 0)],
          ['当前衰减', `${Math.round(t.rate * 100)}%`],
          ['射速', `${Math.round(w.rpm)}`],
          ['一段射程', `${fx(w.range, 1)}m`],
          ['初速', `${Math.round(w.vel)}`],
          ['弹匣', w.mag == null ? '—' : `${w.mag}`],
          ['每匣击杀', r.killsPerMag == null ? '—' : fx(r.killsPerMag)],
          ['首发爆头', `${ms(r.ttkHead.total)}ms`],
          ['需开火', `${t.shots} 发`],
        ]
        return (
          <li key={r.id} className={`card p-4 sm:p-5 ${i === 0 ? 'border-acc border-2' : ''}`}>
            <div className="grid grid-cols-[2.2rem_minmax(0,1fr)_auto] gap-x-3 items-start">
              <span className="num text-4xl leading-none" style={{ color: SERIES_COLORS[i] }}>{i + 1}</span>
              <div className="min-w-0">
                <h3 className="text-xl font-black leading-tight truncate">{w.name}{full && <span className="tag bg-acc text-white align-middle ml-2">满改</span>}</h3>
                <p className="text-sm text-mute flex items-center gap-1.5 flex-wrap">
                  <span className="dot" style={{ background: CLS_COLOR[w.cls] }} />{w.cls}
                  {w.role && <span>· {w.role}</span>}
                  {w.mech.type !== 'normal' && <span className="text-acc">· {w.mechText}</span>}
                </p>
              </div>
              <div className="text-right">
                <div className="num text-4xl leading-none">{fx(r.score)}</div>
                <div className="text-xs text-mute">综合分</div>
              </div>
            </div>

            {full && v && items && (
              <div className="mt-3 text-[15px] bg-soft border border-line px-3 py-2">
                <span className="text-xs text-mute mr-2">配法</span>
                <BuildLine v={v} items={items} kind={kind} />
              </div>
            )}

            <div className="grid sm:grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 mt-4 items-end">
              <div className="flex gap-5">
                <div>
                  <div className="num text-[44px] leading-none text-acc">{ms(t.total)}<small className="text-base text-mute ml-1">ms</small></div>
                  <div className="text-xs text-mute">{distance}m 实战 TTK{t.estimated ? '（估算）' : ''}</div>
                </div>
                <div>
                  <div className="num text-[44px] leading-none">{t.btk}<small className="text-base text-mute ml-1">枪</small></div>
                  <div className="text-xs text-mute">致死枪数</div>
                </div>
              </div>
              <Breakdown t={t} />
            </div>

            <dl className="grid grid-cols-3 gap-x-3 gap-y-2 mt-4 pt-3 border-t border-line">
              {stats.map(([l, v]) => (
                <div key={l}>
                  <dt className="text-xs text-mute">{l}</dt>
                  <dd className="num text-lg leading-tight">{v}</dd>
                </div>
              ))}
            </dl>

            <div className="grid grid-cols-5 gap-2 mt-3">
              {DIMS.map((k) => (
                <div key={k} title={`${DIM_LABEL[k]} ${fx(r.sub[k])}`}>
                  <div className="h-1.5 bg-track"><div className="h-full bg-bar" style={{ width: `${r.sub[k]}%` }} /></div>
                  <div className="text-[11px] text-mute mt-0.5 truncate">{DIM_LABEL[k]}</div>
                </div>
              ))}
            </div>

            <button className="mt-3 text-sm font-medium underline underline-offset-4 decoration-line hover:decoration-acc min-h-[36px]" onClick={() => open(r.id)}>
              {full && v ? '看完整配装、参数变化与衰减曲线' : '查看衰减曲线与详情'}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
