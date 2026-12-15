/** 自检：数据抽检 + 射击机制 + 全量排名耗时。用法：npm run check */
import { readFileSync } from 'node:fs'
import type { Dataset, LoadoutsFile, Settings } from '../src/types'
import { computeTtk, firingMs, firingTerms, rateAt, ttkParts } from '../src/engine/ttk'
import { rank } from '../src/engine/rank'
import { aimScore, applyVariant, buildCands, forAim, sideOf } from '../src/engine/loadout'
import { MEET_KEY } from '../src/types'
import { PLAY_SETTINGS, playOf } from '../src/engine/loadout'
import { candidatesOf, PLAYS } from '../src/engine/loadout'
import { distinctVariants, variantLabels } from '../src/engine/variants'
import { TOLERANCE_STEP } from '../src/engine/scorer'

const data: Dataset = JSON.parse(readFileSync(new URL('../public/data/weapons_mp.json', import.meta.url), 'utf8'))
const byId = new Map(data.weapons.map((w) => [w.id, w]))
let fail = 0
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fail++
}
const near = (a: number, b: number) => Math.abs(a - b) < 0.6

ok(data.weapons.length === 69, `武器总数 ${data.weapons.length} = 69`)

const m4 = byId.get('18010000001')!
ok(m4.dmg === 20 && m4.rpm === 800 && m4.range === 25 && m4.mult.head === 1.9, 'M4A1：伤害 20、800 RPM、一段 25m、爆头 1.9x')
ok(rateAt(m4, 25) === 1 && rateAt(m4, 26) === 0.85, 'M4A1：25m 满伤，26m 起 85%')
const m4t = computeTtk(m4, 10, 100, 'chest', m4.mult)
ok(m4t.btk === 5 && near(m4t.firingMs, 300), `M4A1 10m 纯胸口：5 枪、击发 ${m4t.firingMs.toFixed(1)}ms（应为 300）`)

const m250 = byId.get('18040000003')!
ok(m250.dmg === 34 && Math.round(m250.rpm) === 550 && m250.triggerMs === 100 && m250.range === 40, 'M250：伤害 34、550 RPM、扳机延迟 100ms、一段 40m')
const m250t = computeTtk(m250, 0, 100, 'chest', m250.mult)
ok(m250t.btk === 3 && near(m250t.total, 100 + 2 * (60000 / m250.rpm)), `M250 0m：3 枪、TTK ${m250t.total.toFixed(1)}ms（含 100ms 延迟）`)

const an = byId.get('18010000052')!
ok(near(firingMs(an, 3), 2 * (60000 / 1800)), `AN94 前 3 发 1800 RPM：3 发耗时 ${firingMs(an, 3).toFixed(1)}ms`)
ok(near(firingMs(an, 4), 2 * (60000 / 1800) + 100), `AN94 第 4 发起 600 RPM：4 发耗时 ${firingMs(an, 4).toFixed(1)}ms`)

const m16 = data.weapons.find((w) => w.name === 'M16A4')!
const cycle = firingMs(m16, 4) // 3 连发内 2 个间隔 + 1 个连发间隔
ok(near(cycle, 2 * (60000 / 896) + 220), `M16A4 三连发：4 发耗时 ${cycle.toFixed(1)}ms`)
ok(Math.abs(3 / (firingMs(m16, 4) / 60000) - m16.rpm) < 2, `M16A4 三连发等效射速 ≈ 表中 ${m16.rpm} RPM`)

// 满改配装（scripts/build_loadouts.py 按 dfttk 公式算出）
const file: LoadoutsFile = JSON.parse(readFileSync(new URL('../public/data/loadouts_mp.json', import.meta.url), 'utf8'))
const lo = forAim(file, 'ads')
const loHip = forAim(file, 'hip')
// 同一套 TTK 参数下：开镜配法的开镜加权分不低于腰射配法，反之亦然
const aimOk = Object.values(file.weapons).every((e) => e.variants.every((v) => {
  const a = { stats: v.stats, ...v.ads }, h = { stats: v.stats, ...v.hip }
  return aimScore(a, 'ads') >= aimScore(h, 'ads') - 1e-6 && aimScore(h, 'hip') >= aimScore(a, 'hip') - 1e-6
}))
ok(aimOk, '开镜配法的后坐力+稳定更高，腰射配法的腰射+操控更高（每套候选都成立）')
const m4ads = lo.weapons['18010000001'].variants[0], m4hip = loHip.weapons['18010000001'].variants[0]
const grip = (v: typeof m4ads) => file.items[v.build.find((p) => p[0] === '前握把')![1]][0]
ok(grip(m4hip) === '竞赛阻手器' && grip(m4ads) !== '竞赛阻手器' && m4ads.panel[1] > m4hip.panel[1],
  `M4A1 前握把：腰射 ${grip(m4hip)}，开镜 ${grip(m4ads)}；后坐力控制 腰射 ${m4hip.panel[1]} / 开镜 ${m4ads.panel[1]}`)
ok(data.weapons.every((w) => lo.weapons[w.id]?.variants.length > 0), `配装表覆盖全部 ${data.weapons.length} 把枪，每把至少 1 套候选`)
ok(Object.values(lo.weapons).every((e) => [e.bare, ...e.variants].every((v) => v.build.every(([, i]) => lo.items[i]))), '配装里引用的配件都有名称')
// 开镜时间与后坐倍率（按 dfttk 属性曲线换算）
const feelOk = Object.values(file.weapons).every((e) => [e.bare, ...e.variants.flatMap((v) => [v.ads, v.hip])].every((f) =>
  Number.isInteger(f.adsMs) && f.adsMs >= 100 && f.adsMs <= 1000 && f.recoil.length === 4 && f.recoil.every((x) => x > 0 && x < 3)))
ok(feelOk && Object.values(file.weapons).every((e) => e.bare.recoil.every((x) => x === 1)), '每套配装都有开镜时间和 4 项后坐倍率，裸枪倍率都是 1')
// 手算：M4A1 操控 58 → 曲线 0.30235s → 302ms；开镜配法操控 27 → 0.5757s → 575ms；
// 后坐力控制主属性 41 → 65（+24）→ 曲线 0.6539，握把连射垂直 +8%、水平 −24%，消音器单点 −24%
// （远射程 31.75m + 60 发弹匣那套）
const m4f = file.weapons['18010000001']
const m4h = m4f.variants.find((v) => v.stats.range === 31.75 && v.stats.mag === 60)!
ok(m4f.bare.adsMs === 302 && m4h.ads.adsMs === 575 && m4h.ads.recoil.join() === '0.71,0.5,0.55,0.34',
  `M4A1 开镜时间 裸枪 ${m4f.bare.adsMs}ms / 开镜配法 ${m4h.ads.adsMs}ms，后坐倍率 ${m4h.ads.recoil.join(' / ')}（手算 302 / 575，0.71 / 0.5 / 0.55 / 0.34）`)
ok(m4h.hip.adsMs < m4h.ads.adsMs, `M4A1 腰射配法开镜更快：${m4h.hip.adsMs}ms < ${m4h.ads.adsMs}ms`)
// 裸枪（只装默认件）应与数据表一致：伤害、射速、射程、初速、衰减
const bareOk = data.weapons.filter((w) => {
  const b = lo.weapons[w.id].bare.stats
  return Math.abs(b.dmg - w.dmg) < 1e-6 && Math.abs(b.rpm - w.rpm) < 1 && Math.abs(b.vel - w.vel) < 0.5 && Math.abs(b.range - w.range) < 0.01 &&
    b.falloff.length === w.falloff.length && b.falloff.every((f, i) => Math.abs(f.rate - w.falloff[i].rate) < 0.01) // SVD 表中 0.62，dfttk 0.625
})
ok(bareOk.length === data.weapons.length, `裸枪参数与数据表一致：${bareOk.length}/${data.weapons.length}`)
// M4A1 射程最远的一套：AR加百列长枪管组合（射程 +27%，长度调校 +10）+ 死寂消音器（射速 −15%）
const m4full = lo.weapons[m4.id].variants[0].stats
ok(near(m4full.range, 31.75) && Math.abs(m4full.vel - 761.365) < 0.01 && Math.abs(m4full.rpm - 60 / (0.075 * 1.15)) < 0.01,
  `M4A1 满改（远射程版）：一段射程 ${m4full.range}m、初速 ${m4full.vel}、射速 ${m4full.rpm.toFixed(1)}（应为 31.75 / 761.365 / 695.7）`)
const m4w = applyVariant(m4, lo.weapons[m4.id].variants[0], lo.weapons[m4.id].bare)
ok(rateAt(m4w, 31.75) === 1 && rateAt(m4w, 31.8) === 0.85, 'M4A1 满改：31.75m 仍满伤，之后 85%')
const qjb = Object.entries(lo.weapons).find(([, e]) => e.variants.some((v) => v.stats.mech.type === 'scaled'))
if (qjb) {
  const v = qjb[1].variants.find((x) => x.stats.mech.type === 'scaled')!
  const w = applyVariant(byId.get(qjb[0])!, v, qjb[1].bare)
  const m = v.stats.mech as { scales: number[]; sustained: number }
  const exp = (60000 / v.stats.rpm) * (m.scales[0] + m.scales[1] + (m.scales[2] ?? m.sustained))
  ok(near(firingMs(w, 4), exp), `${w.name} 逐发变速：4 发耗时 ${firingMs(w, 4).toFixed(1)}ms`)
}

const settings: Settings = {
  hp: 100, distance: 35, hit: 'chest', acc: 75, dist: { head: 10, upper: 50, lower: 25, arm: 10, leg: 5 },
  classes: [], roles: [], maxTtk: null, minMag: null,
  weights: { ttk: 60, tolerance: 20, mag: 10, head: 10, ballistic: 0 }, build: 'full', aim: 'ads', scene: 'hold',
}
const full = buildCands(data.weapons, lo, 'full')
const bare = buildCands(data.weapons, lo, 'bare')
const t0 = performance.now()
let last
for (let d = 0; d <= 100; d++) last = rank({ seq: d, cands: full, settings: { ...settings, distance: d }, curveIds: [] })
const ms = performance.now() - t0
ok(ms < 1500, `满改：全 69 把枪（${full.flat().length} 套候选）× 101 个距离的排名 + Top5 曲线共耗时 ${ms.toFixed(0)}ms`)
console.log('100m 时满改排名前 5：', last!.ranked.slice(0, 5).map((r) => `${byId.get(r.id)!.name} ${r.score.toFixed(1)}`).join('，'))
const r35f = rank({ seq: 0, cands: full, settings, curveIds: [] })
const r35b = rank({ seq: 0, cands: bare, settings, curveIds: [] })
const dist = settings.dist
const slower = data.weapons.flatMap((w, i) => [0, 10, 20, 35, 50, 70, 100].flatMap((d) => {
  const b = computeTtk(bare[i][0].w, d, 100, 'chest', dist, 75).total
  const f = Math.min(...full[i].map((c) => computeTtk(c.w, d, 100, 'chest', dist, 75).total))
  return f > b + 1e-6 ? [`${w.name}@${d}m`] : []
}))
ok(!slower.length, `每把枪在 0~100m 都有一套满改不比裸枪慢${slower.length ? `：${slower.join('、')}` : ''}`)
console.log('35m 满改前 5：', r35f.ranked.slice(0, 5).map((r) => `${byId.get(r.id)!.name} ${r.ttk.total.toFixed(0)}ms`).join('，'))
console.log('35m 裸枪前 5：', r35b.ranked.slice(0, 5).map((r) => `${byId.get(r.id)!.name} ${r.ttk.total.toFixed(0)}ms`).join('，'))

// 遭遇战：TTK = 开镜时间 + 扳机延迟 + 击发 + 飞行
const m4lo = lo.weapons[m4.id]
const m4bareMeet = applyVariant(m4, m4lo.bare, m4lo.bare, true)
const tHold = computeTtk(applyVariant(m4, m4lo.bare, m4lo.bare), 10, 100, 'chest', m4.mult)
const tMeet = computeTtk(m4bareMeet, 10, 100, 'chest', m4.mult)
ok(tMeet.preMs === 302 && near(tMeet.total - tHold.total, 302) && near(tMeet.total, 302 + 300 + (10 / m4.vel) * 1000),
  `M4A1 裸枪 10m 遭遇战 TTK ${tMeet.total.toFixed(1)}ms = 开镜 302 + 击发 300 + 飞行 ${((10 / m4.vel) * 1000).toFixed(1)}`)
// 遭遇战挑法：不影响 TTK 的配件先让开镜最快，开镜一样快再按偏好
const loMeet = { ads: forAim(file, 'ads', true) }
// 直接在原始文件上逐套比较（架枪会去掉只为遭遇战保留的取舍，按序号对不上）
const allV = Object.entries(file.weapons).flatMap(([id, e]) => e.variants.map((v, j) => ({ name: byId.get(id)!.name, v, j })))
const meetSlower = allV.filter(({ v }) => sideOf(v, MEET_KEY.ads, 'ads').adsMs > Math.min(v.ads.adsMs, v.hip.adsMs)).map(({ name, j }) => `${name} 方案${j + 1}`)
ok(!meetSlower.length, `遭遇战挑法的开镜时间不比开镜、腰射挑法慢（全部 ${allV.length} 套）${meetSlower.length ? `：${meetSlower.slice(0, 5).join('、')}` : ''}`)
// 注：同一套射击参数可能由不同配件凑出（如两种 30 发弹匣、TTK 效果相同的消音器），各挑法会在这些等价件里按各自标准挑
const meetOnly = allV.filter(({ v }) => v.meet).length
ok(Object.values(lo.weapons).reduce((n, e) => n + e.variants.length, 0) === allV.length - meetOnly && Object.values(loMeet.ads.weapons).reduce((n, e) => n + e.variants.length, 0) === allV.length,
  `架枪用 ${allV.length - meetOnly} 套候选，遭遇战另加 ${meetOnly} 套只为遭遇战保留的开镜更快取舍`)
const meetAds = buildCands(data.weapons, loMeet.ads, 'full', 'ads', true)
// 腰射 = 腰射偏好 + 不算开镜时间
const hipSet = buildCands(data.weapons, loHip, 'full', 'hip', false)
ok(meetAds.every((list, i) => list.every((c, j) => c.w.preMs === loMeet.ads.weapons[data.weapons[i].id].variants[j].adsMs)), '遭遇战：每套候选都带上自己（遭遇战挑法）的开镜时间')
const r10m = rank({ seq: 0, cands: meetAds, settings: { ...settings, distance: 10, scene: 'meet' }, curveIds: [] })
const m4pick = loMeet.ads.weapons[m4.id].variants[r10m.picks[m4.id]]
ok(m4pick.adsMs <= 200, `遭遇战 10m M4A1 选开镜 ${m4pick.adsMs}ms 的轻量配法（射程 ${m4pick.stats.range}m）`)
const r35a = rank({ seq: 0, cands: meetAds, settings: { ...settings, scene: 'meet' }, curveIds: [] })
const m4a = loMeet.ads.weapons[m4.id].variants[r35a.picks[m4.id]]
console.log(`M4A1 35m 遭遇战（开镜偏好）：射程 ${m4a.stats.range}m、弹匣 ${m4a.stats.mag}、开镜 ${m4a.adsMs}ms（同一套按开镜挑 ${forAim(file, 'ads', true).weapons[m4.id].variants.length && file.weapons[m4.id].variants.find((v) => JSON.stringify(v.stats) === JSON.stringify(m4a.stats))!.ads.adsMs}ms）`)
const r35m = rank({ seq: 0, cands: meetAds, settings: { ...settings, scene: 'meet' }, curveIds: [] })
console.log('35m 遭遇战前 5：', r35m.ranked.slice(0, 5).map((r) => `${byId.get(r.id)!.name} ${r.ttk.total.toFixed(0)}ms（开镜 ${r.ttk.preMs}）`).join('，'))
const r35h = rank({ seq: 0, cands: hipSet, settings: { ...settings, aim: 'hip', scene: 'hold' }, curveIds: [] })
ok(r35h.ranked.every((r) => r.ttk.preMs === 0), '腰射不算开镜时间')
console.log('35m 腰射前 5：', r35h.ranked.slice(0, 5).map((r) => `${byId.get(r.id)!.name} ${r.ttk.total.toFixed(0)}ms`).join('，'))
// 打法只有三种：旧设置里的“腰射 + 遭遇战”归成遭遇战（开镜）
ok(playOf({ aim: 'hip', scene: 'meet' }) === 'meet' && PLAY_SETTINGS.meet.aim === 'ads' && playOf(PLAY_SETTINGS.hip) === 'hip' && playOf(PLAY_SETTINGS.hold) === 'hold',
  '打法 架枪 / 遭遇战 / 腰射 与内部设置一一对应，矛盾组合会被归一')
// 一个弹匣内打不死：霰弹枪远距离、725 双管超过 2 发都算；复合弓弹匣 1 发（装填算在射击间隔里）不算
const byName = (n: string) => data.weapons.find((w) => w.name === n)!
const nk = (n: string, d: number, acc = 75) => computeTtk(bare[data.weapons.indexOf(byName(n))][0].w, d, 100, 'chest', dist, acc).noKill
ok(nk('M1014霰弹枪', 35) && nk('725双管霰弹枪', 20) && !nk('725双管霰弹枪', 5, 100) && !nk('复合弓', 35) && !nk('M4A1', 100),
  '一匣打不死：M1014 35m、725 双管 20m 是；725 双管 5m 全中、复合弓 35m、M4A1 100m 不是')
const r35all = rank({ seq: 0, cands: full, settings: { ...settings, classes: [] }, curveIds: [] })
ok(r35all.ranked.every((r) => !r.ttk.noKill) && r35all.noKill > 0, `35m 全分类排名：一匣打不死的 ${r35all.noKill} 把不入榜`)
ok(rateAt(byName('R93'), 0) === 0.8 && rateAt(byName('R93'), 45) === 1, 'R93：长度为 0 的满伤段跳过，0m 起 80%，30~60m 100%')

// 挑配装：现在、拉远 20m、首发爆头都更慢，弹匣续航、初速也不更好的那套不当选（“距离容错”按比值打分，会偏爱处处更慢但更平的配法）
let domBad = 0, domN = 0
for (const play of PLAYS) {
  const { aim, scene } = PLAY_SETTINGS[play]
  const meet = scene === 'meet'
  const cands = buildCands(data.weapons, forAim(file, aim, meet), 'full', aim, meet)
  for (const d of [15, 35, 65]) for (const hit of ['chest', 'custom'] as const) {
    const st = { ...settings, ...PLAY_SETTINGS[play], distance: d, hit }
    const r = rank({ seq: 0, cands, settings: st, curveIds: [] })
    for (const x of r.ranked) {
      const list = cands[data.weapons.findIndex((w) => w.id === x.id)]
      const m = (w: (typeof list)[0]['w']) => {
        const t = computeTtk(w, d, st.hp, hit, dist, st.acc)
        return [t.total, computeTtk(w, d + TOLERANCE_STEP, st.hp, hit, dist, st.acc).total, computeTtk(w, d, st.hp, 'oneHead', dist, st.acc).total, -((w.mag ?? 0) / t.shots), -w.vel]
      }
      const me = m(list[x.pick].w)
      domN++
      if (list.some((c, j) => j !== x.pick && !computeTtk(c.w, d, st.hp, hit, dist, st.acc).noKill && (() => { const o = m(c.w); return o.every((v, k) => v <= me[k] + 1e-6) && o.some((v, k) => v < me[k] - 1e-6) })())) domBad++
    }
  }
}
ok(!domBad, `选中的配装不会被同一把枪的另一套全面压制（${domN} 次挑选）${domBad ? `，${domBad} 次被压制` : ''}`)
const marlin = data.weapons.find((w) => w.name.startsWith('Marlin'))!
const rFar = rank({ seq: 0, cands: full, settings: { ...settings, distance: 65, hit: 'custom' }, curveIds: [] })
const marlinT = rFar.ranked.find((x) => x.id === marlin.id)!.ttk.total
ok(marlinT < 700, `Marlin 65m 自定义部位：选 ${marlinT.toFixed(0)}ms 那套（以前会选处处更慢、但拉远后变化小的 980ms）`)

// 详情页：差不多的配法合并，剩下的按特点命名
let listed = 0, totalV = 0, labelBad: string[] = []
for (const play of PLAYS) {
  const { aim, scene } = PLAY_SETTINGS[play]
  const meet = scene === 'meet'
  const lo2 = forAim(file, aim, meet)
  for (const d of [15, 35, 65]) {
    const st = { ...settings, ...PLAY_SETTINGS[play], distance: d }
    const r = rank({ seq: 0, cands: buildCands(data.weapons, lo2, 'full', aim, meet), settings: st, curveIds: [] })
    for (const w of data.weapons) {
      const list = candidatesOf(w, lo2, 'full', aim, meet)
      const ws = list.map((c) => c.cand.w)
      const pick = r.picks[w.id] ?? 0
      const idx = distinctVariants(ws, pick, st)
      const names = variantLabels(idx, ws, list.map((c) => (meet ? c.v?.adsMs ?? null : null)))
      const ns = idx.map((i) => names.get(i)!)
      listed += idx.length
      totalV += ws.length
      if (idx[0] !== pick || new Set(ns).size !== ns.length || ns.some((n) => !n || n.includes('方案'))) labelBad.push(`${w.name} ${play} ${d}m：${ns.join('，')}`)
    }
  }
}
ok(!labelBad.length, `详情页：${totalV} 套合并成 ${listed} 套，理论最强那套一定列出、排第一，名字不重复${labelBad.length ? `：${labelBad.slice(0, 3).join('；')}` : ''}`)
const akmLabels = (play: 'hold' | 'meet') => {
  const { aim, scene } = PLAY_SETTINGS[play]
  const meet = scene === 'meet'
  const lo2 = forAim(file, aim, meet)
  const akm = byName('AKM')
  const st = { ...settings, ...PLAY_SETTINGS[play] }
  const r = rank({ seq: 0, cands: buildCands(data.weapons, lo2, 'full', aim, meet), settings: st, curveIds: [] })
  const list = candidatesOf(akm, lo2, 'full', aim, meet)
  const ws = list.map((c) => c.cand.w)
  const idx = distinctVariants(ws, r.picks[akm.id], st)
  const names = variantLabels(idx, ws, list.map((c) => (meet ? c.v?.adsMs ?? null : null)))
  return { n: list.length, names: idx.map((i) => names.get(i)!) }
}
const akmMeet = akmLabels('meet'), akmHold = akmLabels('hold')
ok(akmMeet.n === 14 && akmMeet.names.length <= 4 && akmMeet.names.includes('开镜快') && akmMeet.names.includes('弹匣大') && akmHold.names.length === 1,
  `AKM 35m：遭遇战 ${akmMeet.n} 套 → ${akmMeet.names.join(' / ')}；架枪只列 ${akmHold.names.length} 套`)

// 页面上的算式：各项整数加起来正好等于总 TTK；击发耗时按“间隔 × 个数”拆段后加起来等于 firingMs
let formulaN = 0, partsBad = 0, termsBad = 0
for (const set of [full, bare, meetAds, hipSet]) for (const list of set) for (const c of list) {
  for (const d of [0, 7, 25, 35, 60, 100]) for (const hit of ['chest', 'oneHead', 'custom'] as const) for (const acc of [100, 75, 33]) {
    const t = computeTtk(c.w, d, 100, hit, dist, acc)
    const p = ttkParts(t)
    formulaN++
    if (p.reduce((a, x) => a + x.v, 0) !== Math.round(t.total) || p.some((x) => x.v < 0) || p.some((x) => x.k === 'pre') !== t.preMs > 0) partsBad++
    if (Math.abs(firingTerms(c.w, t.shots).reduce((a, x) => a + x.gap * x.n, 0) - t.firingMs) > 1e-6) termsBad++
  }
}
ok(!partsBad, `算式各项取整后加起来等于总 TTK（${formulaN} 组：全部候选 × 6 个距离 × 3 种命中 × 3 档命中率）${partsBad ? `，${partsBad} 组不等` : ''}`)
ok(!termsBad, `击发耗时拆成“间隔 × 个数”后加起来等于逐发累计的结果${termsBad ? `，${termsBad} 组不等` : ''}`)
const m4meet = meetAds[data.weapons.indexOf(m4)][r10m.picks[m4.id]].w
const ex = computeTtk(m4meet, 10, 100, 'chest', dist, 75)
const LBL = { pre: '开镜', trigger: '扳机', fire: '击发', travel: '飞行' }
console.log(`算式示例（M4A1 遭遇战 10m 命中率 75%）：${ttkParts(ex).map((x) => `${LBL[x.k]} ${x.v}${x.k === 'fire' ? `（${ex.shots} 发）` : ''}`).join(' + ')} = ${Math.round(ex.total)} ms`)

const att = JSON.parse(readFileSync(new URL('../public/data/attachments_mp.json', import.meta.url), 'utf8')) as {
  items: Record<string, [string, string, string]>
  weapons: Record<string, { total: number; slots: { name: string; items: string[] }[] }>
}
ok(data.weapons.every((w) => att.weapons[w.id]?.total > 0), `配件表覆盖全部 ${data.weapons.length} 把枪，每把至少 1 件`)
ok(Object.values(att.weapons).every((w) => w.slots.every((s) => s.items.every((i) => att.items[i]))), '配件表里引用的配件都有名称')
const m4att = att.weapons[m4.id]
const m4slot = (n: string) => m4att.slots.find((s) => s.name === n)?.items.length ?? 0
ok(m4slot('枪口') === 16 && m4slot('枪管') === 5 && m4slot('弹匣') === 5 && m4att.total === 138,
  `M4A1 配件：枪口 ${m4slot('枪口')}、枪管 ${m4slot('枪管')}、弹匣 ${m4slot('弹匣')}，去重共 ${m4att.total} 件`)

if (fail) {
  console.error(`\n${fail} 项未通过`)
  process.exit(1)
}
console.log('\n全部通过')
