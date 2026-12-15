import { fx } from '../constants'
import { AIM_LABEL, groupBuild } from '../engine/loadout'
import type { Aim, Feel, Loadouts, Variant } from '../types'
import { RARITY_COLOR } from './Attachments'

type Items = Loadouts['items']

export function PartName({ id, items, className = '' }: { id: string; items: Items; className?: string }) {
  const [name, rarity] = items[id] ?? [id, '']
  return (
    <span className={`inline-flex items-center gap-1 min-w-0 ${className}`}>
      <span className="dot" style={{ background: RARITY_COLOR[rarity] ?? '#a3a3a3' }} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** 一行概括：影响 TTK 的配件 + 调校，其余只加面板的配件只计数 */
export function BuildLine({ v, items, aim }: { v: Variant; items: Items; aim?: Aim }) {
  const rows = groupBuild(v.build)
  const key = rows.filter((r) => r.ttk)
  const rest = rows.length - key.length
  const kind = aim ? `${AIM_LABEL[aim]}向` : '加面板'
  if (!key.length) return <span className="text-mute">默认枪管、弹匣{rest ? `，另 ${rest} 种${kind}配件` : ''}</span>
  return (
    <span className="leading-relaxed">
      {key.map((r, i) => (
        <span key={r.id} className="inline-flex items-center max-w-full min-w-0 align-bottom">
          {i > 0 && <span className="text-mute mx-1">+</span>}
          <PartName id={r.id} items={items} />
          {r.tune && <span className="text-acc text-xs ml-0.5 whitespace-nowrap">（{r.tune}）</span>}
        </span>
      ))}
      {rest > 0 && <span className="text-mute text-sm ml-1.5 whitespace-nowrap">另 {rest} 种{aim ? `${AIM_LABEL[aim]}向配件` : '加面板'}</span>}
    </span>
  )
}

/** 配装明细：按配件合并槽位，影响 TTK 的排前面 */
export function BuildList({ v, items }: { v: Variant; items: Items }) {
  const rows = groupBuild(v.build)
  if (!rows.length) return <p className="text-sm text-mute">全部用默认配件。</p>
  return (
    <ul className="divide-y divide-line border-y border-line">
      {rows.map((r) => (
        <li key={`${r.id}${r.tune ?? ''}`} className="grid grid-cols-[6.5em_minmax(0,1fr)_auto] gap-2 items-center py-2 text-[15px]">
          <span className="text-sm text-mute leading-tight">{r.slots.join('、')}</span>
          <span className="min-w-0">
            <PartName id={r.id} items={items} className="max-w-full" />
            {r.tune && <span className="block text-xs text-acc">调校：{r.tune}</span>}
          </span>
          <span className={`tag ${r.ttk ? 'bg-acc text-white' : 'bg-soft text-mute'}`}>{r.ttk ? '影响 TTK' : '加面板'}</span>
        </li>
      ))}
    </ul>
  )
}

/** 面板属性：裸枪 → 当前配装 */
export function PanelBars({ v, bare, names }: { v: Variant; bare: Variant; names: string[] }) {
  return (
    <div className="grid gap-1.5">
      {names.map((n, i) => {
        const a = bare.panel[i]
        const b = v.panel[i]
        return (
          <div key={n} className="grid grid-cols-[6.5em_minmax(0,1fr)_5.5em] items-center gap-2 text-sm">
            <span>{n}</span>
            <div className="h-3 bg-track relative">
              <div className="absolute inset-y-0 left-0 bg-bar/30" style={{ width: `${Math.min(100, a)}%` }} />
              <div className={`absolute inset-y-0 left-0 ${b > a ? 'bg-acc' : 'bg-bar'}`} style={{ width: `${Math.min(100, b)}%`, opacity: b > a ? 0.85 : 1 }} />
            </div>
            <span className="num text-base text-right">
              {b !== a && <span className="text-mute">{fx(a, 0)} → </span>}
              <b className={b > a ? 'text-acc' : b < a ? 'text-ink' : ''}>{fx(b, 0)}</b>
            </span>
          </div>
        )
      })}
    </div>
  )
}

const RECOIL_NAMES = ['连射垂直后坐倍率', '连射水平后坐倍率', '单点垂直后坐倍率', '单点水平后坐倍率']

/** 开镜时间和后坐力倍率：裸枪 → 这套。都是越小越好 */
export function FeelTable({ v, bare, names = RECOIL_NAMES }: { v: Feel; bare: Feel; names?: string[] }) {
  const rows: [string, string, string, number][] = [
    ['开镜时间', `${bare.adsMs} ms`, `${v.adsMs} ms`, v.adsMs - bare.adsMs],
    ...names.map((n, i): [string, string, string, number] => [n.replace('倍率', ''), `${bare.recoil[i].toFixed(2)}×`, `${v.recoil[i].toFixed(2)}×`, v.recoil[i] / bare.recoil[i] - 1]),
  ]
  return (
    <table className="w-full text-[15px]">
      <tbody>
        {rows.map(([l, a, b, d], i) => {
          const sign = d > 0 ? '+' : '−'
          const tag = i === 0 ? `${sign}${Math.abs(d)} ms` : `${sign}${Math.abs(Math.round(d * 100))}%`
          const same = i === 0 ? d === 0 : Math.abs(d) < 0.005
          return (
            <tr key={l} className="border-b border-line">
              <td className="py-1.5 text-sm text-mute whitespace-nowrap">{l}</td>
              <td className="py-1.5 num text-base text-mute text-right whitespace-nowrap">{a}</td>
              <td className={`py-1.5 num text-base text-right whitespace-nowrap pl-3 ${same ? '' : d < 0 ? 'text-acc font-semibold' : 'font-semibold'}`}>{b}</td>
              <td className={`py-1.5 num text-xs text-right whitespace-nowrap pl-2 w-[5.5em] ${same ? 'text-mute' : d < 0 ? 'text-acc' : 'text-ink'}`}>{same ? '不变' : `${tag}${d < 0 ? ' ↓' : ' ↑'}`}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
