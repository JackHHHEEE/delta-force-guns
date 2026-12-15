import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ControlPanel from './components/ControlPanel'
import TopCards from './components/TopCards'
import { ScoreRadar, TtkChart, type Series } from './components/Charts'
import Library from './components/Library'
import WeaponDrawer from './components/WeaponDrawer'
import { DEFAULT_SETTINGS, PRESETS, SERIES_COLORS, load, ms, save } from './constants'
import { TOP_N } from './engine/rank'
import { useRanker } from './useRanker'
import type { Dataset, Settings, Tune, Weapon } from './types'

const HIT_LABEL = { chest: '纯打胸口', oneHead: '首发爆头', custom: '自定义部位' }
const NO_TUNE: Tune = { rangeMul: 1, velMul: 1 }

/** 导入的 JSON 至少要有这些字段才能参与计算 */
function validate(x: unknown): Dataset {
  const d = x as Dataset
  if (!d || !Array.isArray(d.weapons) || !d.weapons.length) throw new Error('缺少 weapons 数组')
  d.weapons.forEach((w: Weapon, i) => {
    const ok =
      typeof w.id === 'string' && typeof w.name === 'string' && typeof w.cls === 'string' &&
      typeof w.dmg === 'number' && typeof w.rpm === 'number' && typeof w.vel === 'number' &&
      w.mult && typeof w.mult.head === 'number' && Array.isArray(w.falloff) && w.falloff.length > 0 && w.mech?.type
    if (!ok) throw new Error(`第 ${i + 1} 把武器字段不完整`)
  })
  return { meta: d.meta ?? { source: '导入数据', mode: 'mp', hp: 100, count: d.weapons.length }, weapons: d.weapons }
}

export default function App() {
  const [data, setData] = useState<Dataset | null>(null)
  const [imported, setImported] = useState(false)
  const [error, setError] = useState('')
  const [s, setS] = useState<Settings>(() => {
    const saved = load<Partial<Settings>>('gs-settings', {})
    return { ...DEFAULT_SETTINGS, ...saved, weights: { ...DEFAULT_SETTINGS.weights, ...saved.weights } }
  })
  const [tunes, setTunes] = useState<Record<string, Tune>>(() => load('gs-tunes', {}))
  const [compare, setCompare] = useState<string[]>(() => load('gs-compare', []))
  const [openId, setOpenId] = useState<string | null>(null)
  const [panel, setPanel] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const loadBuiltIn = useCallback(() => {
    fetch('./data/weapons_mp.json')
      .then((r) => r.json())
      .then((j) => { setData(validate(j)); setImported(false) })
      .catch((e) => setError(`内置数据加载失败：${e.message}`))
  }, [])

  useEffect(() => {
    const stored = load<unknown>('gs-dataset', null)
    if (stored) {
      try { setData(validate(stored)); setImported(true); return } catch { /* 存的数据坏了就回退 */ }
    }
    loadBuiltIn()
  }, [loadBuiltIn])

  useEffect(() => save('gs-settings', s), [s])
  useEffect(() => save('gs-tunes', tunes), [tunes])
  useEffect(() => save('gs-compare', compare), [compare])

  const weapons = useMemo(() => data?.weapons ?? [], [data])
  const byId = useMemo(() => new Map(weapons.map((w) => [w.id, w])), [weapons])
  const res = useRanker(weapons, s, tunes, compare)
  const set = (patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch }))

  const top = res?.ranked.slice(0, TOP_N) ?? []
  const rankOf = useMemo(() => new Map((res?.ranked ?? []).map((r, i) => [r.id, i])), [res])
  const series: Series[] = [
    ...top.map((r, i) => ({ key: r.id, name: byId.get(r.id)?.name ?? r.id, color: SERIES_COLORS[i] })),
    ...compare
      .filter((id) => !top.some((r) => r.id === id) && byId.has(id))
      .map((id, i) => ({ key: id, name: `${byId.get(id)!.name}（对比）`, color: SERIES_COLORS[(TOP_N + i) % SERIES_COLORS.length], dashed: true })),
  ]
  const lead = top[0] && byId.get(top[0].id)

  const onImport = async (f: File) => {
    try {
      const d = validate(JSON.parse(await f.text()))
      setData(d); setImported(true); setError('')
      save('gs-dataset', d)
    } catch (e) {
      setError(`导入失败：${(e as Error).message}`)
    }
  }
  const restore = () => {
    try { localStorage.removeItem('gs-dataset') } catch { /* 忽略 */ }
    loadBuiltIn()
  }

  const opened = openId ? byId.get(openId) : undefined

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-line">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-3 flex items-center gap-3 flex-wrap">
          <h1 className="text-lg font-black whitespace-nowrap">三角洲行动 <span className="text-acc">·</span> 全面战场算枪</h1>
          <span className="text-sm text-mute hidden md:inline">100 血 · 无护甲 · {weapons.length} 把武器</span>
          <div className="ml-auto flex items-center gap-2">
            {imported && <button className="text-sm underline underline-offset-4 min-h-[40px] px-1" onClick={restore}>恢复内置数据</button>}
            <button className="btn !min-h-[40px] text-sm" onClick={() => fileRef.current?.click()}><span className="hidden sm:inline">导入/更新 JSON 数据</span><span className="sm:hidden">导入数据</span></button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = '' }} />
          </div>
        </div>
        {(error || imported) && (
          <div className={`text-sm px-4 sm:px-6 py-1.5 ${error ? 'bg-acc text-white' : 'bg-soft text-mute'}`}>
            <div className="max-w-[1320px] mx-auto">{error || `正在使用导入的数据：${data?.meta.source ?? ''}（${weapons.length} 把）`}</div>
          </div>
        )}
      </header>

      <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-8">
        {/* 手机端：常用条件放在顶部，其余收起 */}
        <div className="lg:hidden card p-3 mb-4 grid gap-3">
          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map((p) => (
              <button key={p.key} className="chip justify-center" aria-pressed={s.distance === p.distance && p.weights.ttk === s.weights.ttk}
                onClick={() => set({ distance: p.distance, weights: p.weights, classes: p.classes })}>{p.label}</button>
            ))}
          </div>
          <label className="grid grid-cols-[auto_minmax(0,1fr)_3.2em] items-center gap-3">
            <span className="text-sm text-mute">距离</span>
            <input type="range" min={0} max={100} value={s.distance} onChange={(e) => set({ distance: +e.target.value })} />
            <span className="num text-xl text-right">{s.distance}m</span>
          </label>
          <button className="btn" aria-expanded={panel} onClick={() => setPanel((v) => !v)}>
            {panel ? '收起条件与权重' : '更多条件与权重'}
          </button>
        </div>

        <aside className={`${panel ? 'block' : 'hidden'} lg:block mb-6 lg:mb-0`}>
          <div className="lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto card p-4 lg:pr-3">
            <ControlPanel s={s} set={set} reset={() => { setS(DEFAULT_SETTINGS); setTunes({}) }} />
          </div>
        </aside>

        <div className="grid gap-8 min-w-0">
          <section>
            <p className="text-sm text-mute mb-1">{s.distance}m · {HIT_LABEL[s.hit]} · 命中率 {s.acc}% · {s.hp} 血</p>
            <h2 className="text-[clamp(26px,3.6vw,42px)] font-black leading-[1.08]">
              {!res ? '正在计算…' : lead ? `${lead.name} 综合第一，实战 TTK ${ms(top[0].ttk.total)} ms` : '没有符合条件的武器'}
            </h2>
            {res && (
              <p className="text-mute mt-2">
                在 {res.ranked.length} 把候选武器中排名{res.excluded ? `（${res.excluded} 把被分类、兵种或门槛排除）` : ''}，Web Worker 计算用时 {res.ms.toFixed(1)} ms。
              </p>
            )}
          </section>

          <section>
            <TopCards top={top} byId={byId} distance={s.distance} open={setOpenId} />
          </section>

          <section className="grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4">
            <div className="card p-4">
              <h3 className="font-bold">距离-TTK 曲线</h3>
              <p className="text-sm text-mute mb-2">0~100m，含扳机延迟与子弹飞行时间；虚线是你加入对比的武器</p>
              {res && <TtkChart rows={res.curves} series={series} distance={s.distance} />}
            </div>
            <div className="card p-4">
              <h3 className="font-bold">5 维得分对比</h3>
              <p className="text-sm text-mute mb-2">各维度在当前候选武器中归一化到 0~100</p>
              {res && <ScoreRadar items={top.map((r, i) => ({ r, name: byId.get(r.id)?.name ?? r.id, color: SERIES_COLORS[i] }))} />}
            </div>
          </section>

          <section>
            <h2 className="text-[clamp(22px,2.6vw,30px)] font-black">全部武器</h2>
            <p className="text-mute mt-1 mb-3">按分类列出，卡片上是当前距离的致死枪数和实战 TTK，右上角是综合排名。点开可看衰减曲线、模拟改装或加入曲线对比。</p>
            <Library weapons={weapons} s={s} tunes={tunes} rankOf={rankOf} compare={compare} open={setOpenId} />
          </section>

          <footer className="border-t border-line pt-5 pb-10 text-sm text-mute grid gap-2">
            <p><b className="text-ink">数据</b>：《三角洲行动》完整实测数据总表（全面战场 MP），69 把武器的基础伤害、部位倍率、精确射速、扳机延迟、初速、多段衰减和射击机制；弹匣与兵种取自全面战场全枪械数据表 v2（SVCH 缺）。</p>
            <p><b className="text-ink">计算</b>：实战 TTK = 扳机延迟 + 击发耗时 + 距离 ÷ 初速；击发耗时按“致死枪数 ÷ 命中率”需要开火的发数计算。三连发与“前 3 发高射速”逐发累计间隔。纯打胸口按上胸倍率。霰弹枪弹丸命中数是估算。</p>
            <p><b className="text-ink">没有的数据</b>：表中没有配件属性与兼容关系，也没有后坐力、操控、据枪稳定、腰射数值，所以不做满改配装优化，只提供射程/初速倍率的手动模拟。</p>
          </footer>
        </div>
      </main>

      {opened && (
        <WeaponDrawer
          w={opened}
          s={s}
          tune={tunes[opened.id] ?? NO_TUNE}
          setTune={(t) => setTunes((p) => {
            const n = { ...p }
            if (t.rangeMul === 1 && t.velMul === 1) delete n[opened.id]
            else n[opened.id] = t
            return n
          })}
          inCompare={compare.includes(opened.id)}
          toggleCompare={() => setCompare((c) => (c.includes(opened.id) ? c.filter((x) => x !== opened.id) : [...c, opened.id]))}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  )
}
