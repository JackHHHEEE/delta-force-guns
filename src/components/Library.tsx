import { useState } from 'react'
import { CLS, CLS_COLOR, ms } from '../constants'
import { computeTtk } from '../engine/ttk'
import type { Settings, Tune, Weapon } from '../types'

interface Props {
  weapons: Weapon[]
  s: Settings
  tunes: Record<string, Tune>
  rankOf: Map<string, number>
  compare: string[]
  open: (id: string) => void
}

/** 全部武器按分类列出，点枪名打开详情抽屉 */
export default function Library({ weapons, s, tunes, rankOf, compare, open }: Props) {
  const [cls, setCls] = useState(CLS[0])
  const list = weapons.filter((w) => w.cls === cls)
  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {CLS.map((c) => (
          <button key={c} className="chip" aria-pressed={c === cls} onClick={() => setCls(c)}>
            <span className="dot" style={{ background: CLS_COLOR[c] }} />{c}
            <span className="opacity-60 num">{weapons.filter((w) => w.cls === c).length}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] gap-2">
        {list.map((w) => {
          const t = computeTtk(w, s.distance, s.hp, s.hit, s.dist, tunes[w.id], s.acc)
          const rk = rankOf.get(w.id)
          return (
            <button key={w.id} onClick={() => open(w.id)} className="card p-3 text-left hover:border-ink min-h-[72px] relative">
              <b className="block truncate pr-8">{w.name}</b>
              <span className="num text-[15px] text-mute">{t.btk} 枪 · {ms(t.total)} ms</span>
              {rk != null && (
                <span className={`absolute top-2 right-2 num text-sm px-1.5 ${rk < 5 ? 'bg-acc text-white' : 'text-mute'}`}>#{rk + 1}</span>
              )}
              {compare.includes(w.id) && <span className="block text-xs text-acc">曲线对比中</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
