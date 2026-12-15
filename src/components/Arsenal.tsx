import { useMemo, useState } from 'react'
import { CLS, CLS_COLOR, ROLES, fx, ms } from '../constants'
import { computeTtk } from '../engine/ttk'
import { panelKind } from '../engine/loadout'
import type { Loadouts, Settings, TtkResult, Variant, Weapon } from '../types'
import { BuildLine } from './Build'
import { BuildToggle } from './ControlPanel'

export interface ArsenalRow {
  /** 当前选用的那一套（满改或裸枪） */
  w: Weapon
  bare: Weapon
  v: Variant | null
  bareV: Variant | null
  rank: number | null
}

interface Props {
  rows: ArsenalRow[]
  s: Settings
  set: (patch: Partial<Settings>) => void
  items: Loadouts['items'] | null
  open: (id: string) => void
}

type Key = 'name' | 'cls' | 'role' | 'dmg' | 'head' | 'rpm' | 'range' | 'vel' | 'mag' | 'ads' | 'btk' | 'ttk' | 'rank'
interface Item extends ArsenalRow { t: TtkResult }
interface Col {
  k: Key
  l: string
  get: (r: Item) => number | string | null
  show?: (r: Item) => string
  /** 满改后与裸枪不同就标橙 */
  diff?: (r: Item) => number | null
  /** 默认降序（数值越大越好） */
  desc?: boolean
}

const HIT_LABEL = { chest: '纯打胸口', oneHead: '首发爆头', custom: '自定义部位' }
const COLS: Col[] = [
  { k: 'dmg', l: '伤害', get: (r) => r.w.dmg * r.w.pellets, show: (r) => `${fx(r.w.dmg, 1)}${r.w.pellets > 1 ? `×${r.w.pellets}` : ''}`, diff: ({ w }) => w.dmg, desc: true },
  { k: 'head', l: '爆头', get: (r) => r.w.mult.head, show: (r) => `${fx(r.w.mult.head, 2)}x`, diff: ({ w }) => w.mult.head, desc: true },
  { k: 'rpm', l: '射速', get: (r) => r.w.rpm, show: (r) => `${Math.round(r.w.rpm)}`, diff: ({ w }) => Math.round(w.rpm), desc: true },
  { k: 'range', l: '一段射程', get: (r) => r.w.range, show: (r) => `${fx(r.w.range, 1)}m`, diff: ({ w }) => w.range, desc: true },
  { k: 'vel', l: '初速', get: (r) => r.w.vel, show: (r) => `${Math.round(r.w.vel)}`, diff: ({ w }) => Math.round(w.vel), desc: true },
  { k: 'mag', l: '弹匣', get: (r) => r.w.mag, show: (r) => (r.w.mag == null ? '—' : `${r.w.mag}`), diff: ({ w }) => w.mag, desc: true },
  { k: 'ads', l: '开镜', get: (r) => r.v?.adsMs ?? null, show: (r) => (r.v ? `${r.v.adsMs}ms` : '—'), diff: ({ v }) => v?.adsMs ?? null },
  { k: 'btk', l: '致死枪数', get: (r) => r.t.btk, show: (r) => `${r.t.btk}` },
  { k: 'ttk', l: '实战 TTK', get: (r) => r.t.total, show: (r) => `${ms(r.t.total)}ms` },
  { k: 'rank', l: '综合排名', get: (r) => r.rank, show: (r) => (r.rank == null ? '—' : `#${r.rank + 1}`) },
]
const SORTS: [Key, string][] = [['cls', '分类'], ['ttk', 'TTK'], ['rank', '排名'], ['dmg', '伤害'], ['rpm', '射速'], ['range', '射程'], ['vel', '初速'], ['mag', '弹匣'], ['ads', '开镜']]

/** 首页：全部枪械，按分类、兵种筛选，点表头排序，点枪名看详情和满改配装 */
export default function Arsenal({ rows, s, set, items, open }: Props) {
  const [cls, setCls] = useState('')
  const [role, setRole] = useState('')
  const [sort, setSort] = useState<{ k: Key; desc: boolean }>({ k: 'cls', desc: false })
  const full = s.build === 'full'

  const list = useMemo(() => {
    const all: Item[] = rows.map((r) => ({ ...r, t: computeTtk(r.w, s.distance, s.hp, s.hit, s.dist, s.acc) }))
    const f = all.filter((r) => (!cls || r.w.cls === cls) && (!role || r.w.role === role || (role !== '全兵种' && r.w.role === '全兵种')))
    const col = COLS.find((c) => c.k === sort.k)
    const val = (r: Item): number | string | null =>
      sort.k === 'name' ? r.w.name : sort.k === 'cls' ? CLS.indexOf(r.w.cls) : sort.k === 'role' ? ROLES.indexOf(r.w.role ?? '') : col!.get(r)
    return f.sort((a, b) => {
      const x = val(a), y = val(b)
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1 // 空值总在最后
      const c = typeof x === 'string' ? x.localeCompare(y as string, 'zh') : x - (y as number)
      return (sort.desc ? -c : c) || a.t.total - b.t.total
    })
  }, [rows, s.distance, s.hp, s.hit, s.dist, s.acc, cls, role, sort])

  const by = (k: Key) => {
    const desc = COLS.find((c) => c.k === k)?.desc ?? false
    setSort((p) => (p.k === k ? { k, desc: !p.desc } : { k, desc }))
  }
  const arrow = (k: Key) => (sort.k === k ? (sort.desc ? ' ↓' : ' ↑') : '')
  const cell = (c: Col, r: Item) => {
    const bare = { ...r, w: r.bare, v: r.bareV }
    const changed = full && c.diff && c.diff(r) !== c.diff(bare)
    return { text: c.show ? c.show(r) : String(c.get(r) ?? '—'), changed, title: changed ? `裸枪 ${c.show!(bare)}` : undefined }
  }
  const count = (c: string) => rows.filter((r) => r.w.cls === c).length

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="card p-3 sm:p-4 grid gap-3 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)] md:items-center md:gap-6">
        <BuildToggle s={s} set={set} />
        <label className="grid grid-cols-[auto_minmax(0,1fr)_3.4em] items-center gap-3">
          <span className="text-sm text-mute">交火距离</span>
          <input type="range" min={0} max={100} value={s.distance} onChange={(e) => set({ distance: +e.target.value })} />
          <span className="num text-2xl text-right">{s.distance}m</span>
        </label>
        <p className="text-xs text-mute md:col-span-2 -mt-1">
          数值是{full ? `每把枪在当前条件下“理论最强”那套满改配装（握把、护木片等全往${s.aim === 'ads' ? '开镜' : '腰射'}一个方向堆，不代表实战综合最强）` : '裸枪（默认配件）'}的；TTK 按 {s.scene === 'meet' && items ? '遭遇战（含开镜时间）' : '架枪（不含开镜时间）'} · {HIT_LABEL[s.hit]} · 命中率 {s.acc}% · {s.hp} 血计算，命中设定和权重在右上角“算枪排名”里改。
          {full && <> 标<span className="text-acc">橙色</span>的数值是满改后跟裸枪不一样的（鼠标停留可看裸枪数值）。</>}
        </p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-mute w-9 shrink-0">分类</span>
          <button className="chip" aria-pressed={!cls} onClick={() => setCls('')}>全部 <span className="opacity-60 num">{rows.length}</span></button>
          {CLS.map((c) => (
            <button key={c} className="chip" aria-pressed={cls === c} onClick={() => setCls(cls === c ? '' : c)}>
              <span className="dot" style={{ background: CLS_COLOR[c] }} />{c}<span className="opacity-60 num">{count(c)}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-mute w-9 shrink-0">兵种</span>
          <button className="chip" aria-pressed={!role} onClick={() => setRole('')}>全部</button>
          {ROLES.map((r) => (
            <button key={r} className="chip" aria-pressed={role === r} onClick={() => setRole(role === r ? '' : r)}>{r}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 md:hidden">
          <span className="text-sm text-mute w-9 shrink-0">排序</span>
          {SORTS.map(([k, l]) => (
            <button key={k} className="chip !min-h-[36px] !px-2.5 text-sm" aria-pressed={sort.k === k} onClick={() => by(k)}>{l}{arrow(k)}</button>
          ))}
        </div>
        <p className="text-sm text-mute">共 <b className="num text-lg text-ink">{list.length}</b> 把{role && role !== '全兵种' ? `（含全兵种通用）` : ''}，点枪名看{full ? '满改配装和' : ''}详情</p>
      </div>

      {/* 桌面：表格 */}
      <div className="hidden md:block card overflow-x-auto">
        <table className="w-full text-[15px]">
          <thead className="bg-soft text-sm text-mute">
            <tr>
              <th className="text-left font-medium px-3 py-2"><button className="min-h-[36px]" onClick={() => by('name')}>枪械{arrow('name')}</button></th>
              <th className="text-left font-medium px-2"><button className="min-h-[36px]" onClick={() => by('cls')}>分类{arrow('cls')}</button></th>
              <th className="text-left font-medium px-2"><button className="min-h-[36px]" onClick={() => by('role')}>兵种{arrow('role')}</button></th>
              {COLS.map((c) => (
                <th key={c.k} className="text-right font-medium px-2 whitespace-nowrap">
                  <button className="min-h-[36px]" onClick={() => by(c.k)}>{c.l}{arrow(c.k)}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.w.id} className="border-t border-line hover:bg-soft/60 align-top">
                <td className="px-3 py-2 min-w-[170px] max-w-[280px]">
                  <button className="font-bold text-left hover:text-acc underline-offset-4 hover:underline" onClick={() => open(r.w.id)}>{r.w.name}</button>
                  {full && r.v && items && (
                    <div className="text-xs text-mute truncate mt-0.5" title={r.v.build.filter((p) => p[2]).map((p) => items[p[1]]?.[0]).join(' + ')}>
                      <BuildLine v={r.v} items={items} kind={panelKind(s.aim, s.scene === 'meet')} />
                    </div>
                  )}
                </td>
                <td className="px-2 py-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><span className="dot" style={{ background: CLS_COLOR[r.w.cls] }} />{r.w.cls}</span></td>
                <td className="px-2 py-2 whitespace-nowrap text-mute">{r.w.role ?? '—'}</td>
                {COLS.map((c) => {
                  const x = cell(c, r)
                  return (
                    <td key={c.k} title={x.title} className={`px-2 py-2 text-right num text-base whitespace-nowrap ${x.changed ? 'text-acc font-semibold' : ''} ${c.k === 'ttk' ? 'font-semibold' : ''} ${c.k === 'rank' && r.rank != null && r.rank < 5 ? 'text-acc' : ''}`}>
                      {x.text}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 手机：卡片 */}
      <ul className="md:hidden grid grid-cols-[minmax(0,1fr)] gap-2">
        {list.map((r) => (
          <li key={r.w.id}>
            <button className="card w-full p-3 text-left hover:border-ink" onClick={() => open(r.w.id)}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <b className="text-[17px] block truncate">{r.w.name}</b>
                  <span className="text-xs text-mute inline-flex items-center gap-1.5"><span className="dot" style={{ background: CLS_COLOR[r.w.cls] }} />{r.w.cls}{r.w.role && ` · ${r.w.role}`}</span>
                </div>
                <div className="text-right shrink-0">
                  <div className="num text-2xl leading-none text-acc">{ms(r.t.total)}<small className="text-xs text-mute ml-0.5">ms</small></div>
                  <div className="text-[11px] text-mute">{r.t.btk} 枪 · {r.rank == null ? '未入榜' : `排名 #${r.rank + 1}`}</div>
                </div>
              </div>
              <dl className="grid grid-cols-3 gap-x-2 gap-y-1 mt-2">
                {COLS.filter((c) => ['dmg', 'rpm', 'range', 'ads', 'mag', 'head'].includes(c.k)).map((c) => {
                  const x = cell(c, r)
                  return (
                    <div key={c.k}>
                      <dt className="text-[11px] text-mute">{c.l}</dt>
                      <dd className={`num text-base leading-tight ${x.changed ? 'text-acc font-semibold' : ''}`}>{x.text}</dd>
                    </div>
                  )
                })}
              </dl>
              {full && r.v && items && (
                <div className="text-xs mt-2 pt-2 border-t border-line"><BuildLine v={r.v} items={items} kind={panelKind(s.aim, s.scene === 'meet')} /></div>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
