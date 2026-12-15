/** 自检：数据抽检 + 射击机制 + 全量排名耗时。用法：npm run check */
import { readFileSync } from 'node:fs'
import type { Dataset, Settings } from '../src/types'
import { computeTtk, firingMs, rateAt } from '../src/engine/ttk'
import { rank } from '../src/engine/rank'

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
const m4t = computeTtk(m4, 10, 100, 'chest', m4.mult, { rangeMul: 1, velMul: 1 })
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

const settings: Settings = {
  hp: 100, distance: 35, hit: 'chest', acc: 75, dist: { head: 10, upper: 50, lower: 25, arm: 10, leg: 5 },
  classes: [], roles: [], maxTtk: null, minMag: null,
  weights: { ttk: 60, tolerance: 20, mag: 10, head: 10, ballistic: 0 },
}
const t0 = performance.now()
let last
for (let d = 0; d <= 100; d++) last = rank({ seq: d, weapons: data.weapons, settings: { ...settings, distance: d }, tunes: {}, curveIds: [] })
const ms = performance.now() - t0
ok(ms < 1000, `全 69 把枪 × 101 个距离的排名 + Top5 曲线共耗时 ${ms.toFixed(0)}ms（< 1 秒）`)
console.log('100m 时排名前 5：', last!.ranked.slice(0, 5).map((r) => `${byId.get(r.id)!.name} ${r.score.toFixed(1)}`).join('，'))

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
