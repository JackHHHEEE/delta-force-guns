import { useEffect, useState } from 'react'

/** public/data/attachments_mp.json，由 scripts/build_attachments.py 生成 */
export interface AttachmentData {
  meta: { source: string; generatedAt: string; note: string }
  /** 配件 ID → [名称, 品质, 类别] */
  items: Record<string, [string, string, string]>
  weapons: Record<string, { total: number; slots: { name: string; items: string[] }[] }>
}

let cache: Promise<AttachmentData> | null = null
export function loadAttachments() {
  if (!cache) {
    cache = fetch('./data/attachments_mp.json').then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<AttachmentData>
    })
    cache.catch(() => { cache = null })
  }
  return cache
}

export const RARITY_COLOR: Record<string, string> = {
  红: '#d9433b', 金: '#c99a12', 紫: '#8b5cf6', 蓝: '#3b82f6', 绿: '#22a06b', 白: '#a3a3a3',
}
const FOLD = 12

export default function Attachments({ weaponId }: { weaponId: string }) {
  const [data, setData] = useState<AttachmentData | null>(null)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())

  useEffect(() => {
    let live = true
    loadAttachments().then((d) => live && setData(d), () => live && setError(true))
    return () => { live = false }
  }, [])
  useEffect(() => setOpen(new Set()), [weaponId])

  const entry = data?.weapons[weaponId]
  const toggle = (name: string) => setOpen((o) => {
    const n = new Set(o)
    if (n.has(name)) n.delete(name)
    else n.add(name)
    return n
  })

  return (
    <section>
      <div className="flex items-baseline gap-2 flex-wrap mb-1">
        <h3 className="font-bold">可装配件{entry && <span className="num text-lg text-mute ml-1">{entry.total} 件</span>}</h3>
        <span className="text-xs text-mute flex items-center gap-2 flex-wrap">
          {['红', '紫', '蓝', '绿'].map((r) => (
            <span key={r} className="inline-flex items-center gap-1"><span className="dot" style={{ background: RARITY_COLOR[r] }} />{r}</span>
          ))}
        </span>
      </div>
      <p className="text-xs text-mute mb-3">
        全面战场全部可选配件，按槽位列出；枪口、导轨等要先装上对应的枪管或护木才能用。满改用到哪几件见上方“满改配装”。数据来自 dfttk.com。
      </p>

      {error && <p className="text-sm text-acc">配件数据加载失败，刷新页面再试。</p>}
      {!data && !error && <p className="text-sm text-mute">正在加载配件…</p>}
      {data && !entry && <p className="text-sm text-mute">这把枪暂无配件数据。</p>}

      {entry && (
        <div className="grid gap-3">
          {entry.slots.map((slot) => {
            const expanded = open.has(slot.name) || slot.items.length <= FOLD + 2
            const shown = expanded ? slot.items : slot.items.slice(0, FOLD)
            return (
              <div key={slot.name} className="grid sm:grid-cols-[5.5em_minmax(0,1fr)] gap-x-2 gap-y-1.5 border-b border-line pb-3">
                <div className="text-sm font-bold leading-6 flex items-baseline gap-1.5 sm:block">
                  {slot.name}
                  <span className="num text-base font-normal text-mute leading-none sm:block">{slot.items.length}</span>
                </div>
                <ul className="flex flex-wrap gap-1.5">
                  {shown.map((id) => {
                    const [name, rarity] = data.items[id] ?? [id, '']
                    return (
                      <li key={id} className="inline-flex items-center gap-1.5 border border-line px-2 py-1 text-[13px] leading-tight" title={`${name}${rarity ? ` · ${rarity}色品质` : ''} · ID ${id}`}>
                        <span className="dot !w-2 !h-2" style={{ background: RARITY_COLOR[rarity] ?? '#d4d4d0' }} />
                        {name}
                      </li>
                    )
                  })}
                  {slot.items.length > FOLD + 2 && (
                    <li>
                      <button
                        className="border border-dashed border-mute px-2 py-1 text-[13px] leading-tight text-mute hover:text-ink hover:border-ink"
                        aria-expanded={expanded}
                        onClick={() => toggle(slot.name)}
                      >
                        {expanded ? '收起' : `展开其余 ${slot.items.length - FOLD} 件`}
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
