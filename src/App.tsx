import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ControlPanel, { MainBar, Presets } from './components/ControlPanel'
import TopCards from './components/TopCards'
import { ScoreRadar, TtkChart, type Series } from './components/Charts'
import Arsenal, { type ArsenalRow } from './components/Arsenal'
import RankList from './components/RankList'
import WeaponDrawer, { type Choice } from './components/WeaponDrawer'
import { BuildLine } from './components/Build'
import { TTK_FORMULA, TTK_TERMS } from './components/Formula'
import { DEFAULT_SETTINGS, SERIES_COLORS, load, ms, save } from './constants'
import { TOP_N } from './engine/rank'
import { PLAY_LABEL, PLAY_SETTINGS, buildCands, candidatesOf, forAim, panelKind, playOf } from './engine/loadout'
import { useRanker } from './useRanker'
import type { Dataset, LoadoutsFile, Settings, Weapon } from './types'

const HIT_LABEL = { chest: '纯打胸口', oneHead: '首发爆头', custom: '自定义部位' }
type Page = 'home' | 'rank'
const pageOf = (): Page => (location.hash === '#rank' ? 'rank' : 'home')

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
  // undefined = 加载中，null = 没有配装数据
  const [loFile, setLoFile] = useState<LoadoutsFile | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [s, setS] = useState<Settings>(() => {
    const saved = load<Partial<Settings>>('gs-settings', {})
    const s = { ...DEFAULT_SETTINGS, ...saved, weights: { ...DEFAULT_SETTINGS.weights, ...saved.weights } }
    // 旧版本可能存了“腰射 + 遭遇战”这种矛盾组合，统一成三种打法之一
    return { ...s, ...PLAY_SETTINGS[playOf(s)] }
  })
  const [compare, setCompare] = useState<string[]>(() => load('gs-compare', []))
  const [openId, setOpenId] = useState<string | null>(null)
  const [panel, setPanel] = useState(false)
  const [page, setPage] = useState<Page>(pageOf)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const on = () => { setPage(pageOf()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const loadBuiltIn = useCallback(() => {
    fetch('./data/weapons_mp.json')
      .then((r) => r.json())
      .then((j) => { setData(validate(j)); setImported(false) })
      .catch((e) => setError(`内置数据加载失败：${e.message}`))
  }, [])

  useEffect(() => {
    const stored = load<unknown>('gs-dataset', null)
    if (stored) {
      try { setData(validate(stored)); setImported(true) } catch { loadBuiltIn() }
    } else loadBuiltIn()
    fetch('./data/loadouts_mp.json')
      .then((r) => (r.ok ? (r.json() as Promise<LoadoutsFile>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setLoFile)
      .catch(() => { setLoFile(null); setError('配装数据加载失败，暂时按裸枪计算') })
  }, [loadBuiltIn])

  useEffect(() => save('gs-settings', s), [s])
  useEffect(() => save('gs-compare', compare), [compare])

  const weapons = useMemo(() => data?.weapons ?? [], [data])
  // 导入的数据可能改过数值，就不套用配装
  const meet = s.scene === 'meet'
  const play = playOf(s)
  const lo = useMemo(() => (loFile ? forAim(loFile, s.aim, meet) : null), [loFile, s.aim, meet])
  const activeLo = imported ? null : lo
  const ready = !!data && (imported || loFile !== undefined)
  const cands = useMemo(() => (ready ? buildCands(weapons, activeLo, s.build, s.aim, meet) : []), [ready, weapons, activeLo, s.build, s.aim, meet])
  const res = useRanker(cands, s, compare)
  const set = (patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch }))
  const full = s.build === 'full' && !!activeLo

  /** 每把枪当前选用的那一套 */
  const choices = useMemo(() => {
    const m = new Map<string, { list: Choice[]; pick: number; bare: Choice }>()
    for (const w of weapons) {
      const list = candidatesOf(w, activeLo, s.build, s.aim, meet)
      const bare = s.build === 'bare' ? list[0] : candidatesOf(w, activeLo, 'bare', s.aim, meet)[0]
      const pick = Math.min(res?.picks[w.id] ?? 0, list.length - 1)
      m.set(w.id, { list, pick, bare })
    }
    return m
  }, [weapons, activeLo, s.build, s.aim, meet, res])
  const byId = useMemo(() => new Map([...choices].map(([id, c]) => [id, c.list[c.pick].cand.w])), [choices])
  const variantOf = (id: string) => {
    const c = choices.get(id)
    return c ? c.list[c.pick].v : null
  }

  const top = res?.ranked.slice(0, TOP_N) ?? []
  const rankOf = useMemo(() => new Map((res?.ranked ?? []).map((r, i) => [r.id, i])), [res])
  const series: Series[] = [
    ...top.map((r, i) => ({ key: r.id, name: byId.get(r.id)?.name ?? r.id, color: SERIES_COLORS[i] })),
    ...compare
      .filter((id) => !top.some((r) => r.id === id) && byId.has(id))
      .map((id, i) => ({ key: id, name: `${byId.get(id)!.name}（对比）`, color: SERIES_COLORS[(TOP_N + i) % SERIES_COLORS.length], dashed: true })),
  ]
  const lead = top[0] && byId.get(top[0].id)
  const leadV = top[0] ? variantOf(top[0].id) : null
  const rows: ArsenalRow[] = useMemo(
    () => weapons.map((w) => {
      const c = choices.get(w.id)!
      return { w: c.list[c.pick].cand.w, bare: c.bare.cand.w, v: c.list[c.pick].v, bareV: c.bare.v, rank: rankOf.get(w.id) ?? null }
    }),
    [weapons, choices, rankOf],
  )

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

  const opened = openId ? choices.get(openId) : undefined
  const mode = `${full ? '满改' : '裸枪'} · ${PLAY_LABEL[play]}`
  const kind = panelKind(play)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-line">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-3 flex items-center gap-3">
          <a href="#" className="text-lg font-black whitespace-nowrap min-w-0 truncate">三角洲行动 <span className="text-acc">·</span> 全面战场算枪</a>
          <span className="text-sm text-mute hidden lg:inline">100 血 · 无护甲 · {weapons.length} 把武器</span>
          <nav className="ml-auto shrink-0">
            {page === 'home' ? (
              <a href="#rank" className="btn-acc !min-h-[40px] text-[15px]">算枪排名<span aria-hidden>→</span></a>
            ) : (
              <a href="#" className="btn !min-h-[40px] inline-flex items-center gap-1.5 text-[15px] whitespace-nowrap"><span aria-hidden>←</span>全部枪械</a>
            )}
          </nav>
        </div>
        {(error || imported) && (
          <div className={`text-sm px-4 sm:px-6 py-1.5 ${error ? 'bg-acc text-white' : 'bg-soft text-mute'}`}>
            <div className="max-w-[1320px] mx-auto">{error || `正在使用导入的数据：${data?.meta.source ?? ''}（${weapons.length} 把），按裸枪计算`}</div>
          </div>
        )}
      </header>

      {page === 'home' ? (
        <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          <section>
            <h2 className="text-[clamp(26px,3.6vw,42px)] font-black leading-[1.08]">全部枪械</h2>
            <p className="text-mute mt-2 max-w-[760px]">
              全面战场 {weapons.length} 把武器，按分类、兵种筛选，点表头排序，点枪名看{full ? '满改配装、' : ''}衰减曲线和部位伤害。
              想看谁最强，点右上角“算枪排名”。
            </p>
          </section>
          {ready ? (
            <Arsenal rows={rows} s={s} set={set} items={activeLo?.items ?? null} open={setOpenId} />
          ) : (
            <p className="text-mute">正在加载数据…</p>
          )}
          <Footer full={full} imported={imported} restore={restore} pick={() => fileRef.current?.click()} />
        </main>
      ) : (
        <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-[minmax(0,1fr)] gap-5">
          <MainBar s={s} set={set} hasLo={!!activeLo} />
          {/* 手机端：快捷场景放在顶部，其余条件收起 */}
          <div className="lg:hidden grid gap-2">
            <Presets s={s} set={set} />
            <button className="btn" aria-expanded={panel} onClick={() => setPanel((v) => !v)}>
              {panel ? '收起命中、分类与权重' : '命中、分类与权重'}
            </button>
          </div>

          <div className="lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-8">
          <aside className={`${panel ? 'block' : 'hidden'} lg:block mb-6 lg:mb-0`}>
            <div className="lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto card p-4 lg:pr-3">
              <ControlPanel s={s} set={set} reset={() => setS(DEFAULT_SETTINGS)} />
            </div>
          </aside>

          <div className="grid gap-8 min-w-0">
            <section>
              <p className="text-sm text-mute mb-1">{mode} · {s.distance}m · {HIT_LABEL[s.hit]} · 命中率 {s.acc}% · {s.hp} 血</p>
              <h2 className="text-[clamp(24px,3vw,36px)] font-black leading-tight">
                {!res ? '正在计算…' : lead ? (
                  <>综合第一 <span className="whitespace-nowrap">{lead.name}</span>
                    <span className="whitespace-nowrap text-acc num ml-3">{ms(top[0].ttk.total)}<small className="text-lg text-mute ml-1 font-normal">ms</small></span></>
                ) : '没有符合条件的武器'}
              </h2>
              {full && leadV && activeLo && (
                <p className="mt-1.5 text-[15px]"><span className="text-mute mr-1.5">配法：</span><BuildLine v={leadV} items={activeLo.items} kind={kind} /></p>
              )}
              <div className="mt-3 border-l-4 border-acc bg-soft/60 px-3 py-2">
                <p className="font-bold text-[clamp(15px,1.5vw,18px)]">{TTK_FORMULA[meet && activeLo ? 'meet' : 'hold']}</p>
                <p className="text-sm text-mute mt-0.5">
                  {TTK_TERMS}{meet && activeLo ? '；开镜时间取这套配装的实际毫秒数' : ''}。卡片里是代入后的算式，点开详情看每一项怎么来的。
                </p>
              </div>
              {res && (
                <p className="text-sm text-mute mt-2">
                  {res.ranked.length} 把入榜
                  {res.excluded ? `，${res.excluded} 把没入榜（${
                    !res.noKill ? '分类、兵种或门槛不符'
                      : res.noKill === res.excluded ? `都是在 ${s.distance}m 一个弹匣内打不死`
                        : `${res.noKill} 把在 ${s.distance}m 一个弹匣内打不死，${res.excluded - res.noKill} 把分类、兵种或门槛不符`}）` : ''}
                  {full ? `。全部 ${cands.reduce((a, c) => a + c.length, 0)} 套候选满改，每把枪挑综合分最高的一套` : ''}，计算用时 {res.ms.toFixed(0)} ms。
                </p>
              )}
            </section>

            <section>
              <TopCards top={top} byId={byId} variantOf={variantOf} items={activeLo?.items ?? null} full={full} kind={kind} distance={s.distance} open={setOpenId} />
            </section>

            <section className="grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4">
              <div className="card p-4">
                <h3 className="font-bold">距离-TTK 曲线</h3>
                <p className="text-sm text-mute mb-2">0~100m 的实战 TTK{meet && activeLo ? '（含开镜时间）' : ''}；虚线是你加入对比的武器，线断开的地方是一个弹匣内打不死</p>
                {res && <TtkChart rows={res.curves} series={series} distance={s.distance} />}
              </div>
              <div className="card p-4">
                <h3 className="font-bold">5 维得分对比</h3>
                <p className="text-sm text-mute mb-2">各维度在当前候选武器中归一化到 0~100</p>
                {res && <ScoreRadar items={top.map((r, i) => ({ r, name: byId.get(r.id)?.name ?? r.id, color: SERIES_COLORS[i] }))} />}
              </div>
            </section>

            {res && res.ranked.length > 0 && (
              <section>
                <h2 className="text-[clamp(22px,2.6vw,30px)] font-black">完整排名</h2>
                <p className="text-mute mt-1 mb-3">全部入榜武器的{mode}名次，点开看{full ? '配装明细、' : ''}衰减曲线和部位伤害。</p>
                <RankList ranked={res.ranked} byId={byId} variantOf={variantOf} items={activeLo?.items ?? null} full={full} kind={kind} open={setOpenId} />
              </section>
            )}

            <Footer full={full} imported={imported} restore={restore} pick={() => fileRef.current?.click()} />
          </div>
          </div>
        </main>
      )}

      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = '' }} />

      {opened && (
        <WeaponDrawer
          list={opened.list}
          pick={opened.pick}
          bare={opened.bare}
          lo={activeLo}
          s={s}
          set={set}
          inCompare={compare.includes(openId!)}
          toggleCompare={() => setCompare((c) => (c.includes(openId!) ? c.filter((x) => x !== openId) : [...c, openId!]))}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  )
}

function Footer({ full, imported, restore, pick }: { full: boolean; imported: boolean; restore: () => void; pick: () => void }) {
  return (
    <footer className="border-t border-line pt-5 pb-10 text-sm text-mute grid gap-2">
      <p><b className="text-ink">数据</b>：裸枪参数来自《三角洲行动》完整实测数据总表（全面战场 MP）；配件属性、槽位联动和计算公式来自 dfttk.com 的武器包。裸枪按 dfttk 算出的伤害、射速、射程、初速、衰减与数据表一致；弹匣按 dfttk 装上默认弹匣件来算，数据表里有 31 把枪的弹匣数跟它不同（如 M16A4 表中 30 发、dfttk 20 发），网站按 dfttk。</p>
      <p><b className="text-ink">实战 TTK</b>：架枪（已开镜等人）和腰射（不开镜直接打）= 扳机延迟 + 击发耗时 + 飞行时间；遭遇战（突然遇敌先开镜）= 开镜时间 + 扳机延迟 + 击发耗时 + 飞行时间。</p>
      <p>
        <b className="text-ink">每一项</b>：致死枪数按每发伤害 = 伤害 × 距离衰减 × 部位倍率（霰弹枪再乘估算的命中弹丸数）累计到打空血量，纯打胸口按上胸倍率，首发爆头只有第一发按头部；
        开火发数 = 致死枪数 ÷ 命中率，向上取整（打空的也要开）；击发耗时 = 第 1 发到最后一发之间的射击间隔之和，连发、前几发高射速、逐发变速都逐发累计；
        飞行时间 = 距离 ÷ 枪口初速；开镜时间按 dfttk 的操控速度曲线换算成这套配装的毫秒数。后坐力和散布不直接算进命中，由你设的命中率代替。
        开火发数超过弹匣的记为“一匣打不死”（TTK 不算换弹），不参与排名。每把枪详情里都有代入数字的逐项算式。
      </p>
      <p><b className="text-ink">满改怎么算</b>：沿槽位树搜索全部配件组合（含枪管联动、一体套件占槽、枪管长度调校），只保留在射程、初速、射速、扳机、弹匣上没有被别的组合全面压制的几套，再加上开镜更快的几种取舍（遭遇战用）；排名时每把枪挑当前打法、距离、命中和权重下综合分最高的一套（现在和拉远 20m 都更慢、弹匣也不多的那套不参与挑选）。详情页把差不多的配法合并（各距离实战 TTK 相差不到 6% 或 25 ms，射程差一两米不算，弹匣少不到 20%），只列各有所长的几套，按特点命名，如射程远、射速快、开镜快、弹匣大；排名仍用全部配法。不影响 TTK 的配件（握把、护木片、枪托等）按打法挑：架枪 = 后坐力控制、据枪稳定性各 1 份 + 操控速度半份；腰射 = 腰际射击精度、操控速度各 1 份 + 后坐力控制半份；遭遇战先挑开镜最快的，开镜一样快再按架枪的标准挑。瞄具不参与，战术设备开启后的属性不计；面板分不直接参与评分，只通过开镜时间影响遭遇战 TTK。{full ? '' : ' 当前是裸枪模式。'}</p>
      <p className="flex flex-wrap gap-3 items-center pt-1">
        <button className="underline underline-offset-4 min-h-[36px]" onClick={pick}>导入/更新 JSON 数据</button>
        {imported && <button className="underline underline-offset-4 min-h-[36px]" onClick={restore}>恢复内置数据</button>}
      </p>
    </footer>
  )
}
