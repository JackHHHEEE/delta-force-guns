import { useState } from 'react'
import { CLS_COLOR, fx, ms } from '../constants'
import type { Loadouts, Ranked, Variant, Weapon } from '../types'
import { BuildLine } from './Build'

interface Props {
  ranked: Ranked[]
  byId: Map<string, Weapon>
  variantOf: (id: string) => Variant | null
  items: Loadouts['items'] | null
  full: boolean
  /** 不影响 TTK 的配件叫法（开镜向 / 腰射向 / 快开镜向） */
  kind: string
  open: (id: string) => void
}

const FOLD = 20

/** 排名页：全部入榜武器的完整名次 */
export default function RankList({ ranked, byId, variantOf, items, full, kind, open }: Props) {
  const [all, setAll] = useState(false)
  const list = all ? ranked : ranked.slice(0, FOLD)
  return (
    <div className="card">
      <ol>
        {list.map((r, i) => {
          const w = byId.get(r.id)!
          const v = variantOf(r.id)
          return (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <button className="w-full text-left px-3 sm:px-4 py-2.5 grid grid-cols-[2.2em_minmax(0,1fr)_auto] gap-x-3 items-center hover:bg-soft/60" onClick={() => open(r.id)}>
                <span className={`num text-2xl leading-none ${i < 5 ? 'text-acc' : 'text-mute'}`}>{i + 1}</span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <b className="truncate">{w.name}</b>
                    <span className="dot" style={{ background: CLS_COLOR[w.cls] }} />
                    <span className="text-xs text-mute whitespace-nowrap">{w.cls}</span>
                  </span>
                  {full && v && items && <span className="block text-xs text-mute truncate"><BuildLine v={v} items={items} kind={kind} /></span>}
                </span>
                <span className="text-right whitespace-nowrap">
                  <span className="num text-xl">{ms(r.ttk.total)}<small className="text-xs text-mute ml-0.5">ms</small></span>
                  <span className="block text-xs text-mute">综合 <b className="num text-sm text-ink">{fx(r.score)}</b> · {r.ttk.btk} 枪</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {ranked.length > FOLD && (
        <button className="w-full min-h-[44px] text-sm font-medium border-t border-line hover:bg-soft" onClick={() => setAll((x) => !x)}>
          {all ? '收起' : `展开全部 ${ranked.length} 把`}
        </button>
      )}
    </div>
  )
}
