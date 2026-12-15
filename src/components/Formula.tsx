import { fx } from '../constants'
import { expectedMult, firingTerms, pelletsHit, shotDamage, type FireTerm } from '../engine/ttk'
import type { Scene, Settings, TtkResult, Weapon } from '../types'
import { playOf } from '../engine/loadout'

/** 实战 TTK 公式的文字版：遭遇战比架枪多一项开镜时间 */
export const TTK_FORMULA: Record<Scene, string> = {
  hold: '实战 TTK = 扳机延迟 + 击发耗时 + 飞行时间',
  meet: '实战 TTK = 开镜时间 + 扳机延迟 + 击发耗时 + 飞行时间',
}

/** 公式里每一项怎么来的（不代入数字） */
export const TTK_TERMS =
  '开火发数 = 致死枪数 ÷ 命中率（向上取整）；击发耗时 = 第 1 发到最后一发之间的射击间隔之和；飞行时间 = 距离 ÷ 枪口初速'

const pct = (x: number) => `${Math.round(x * 100)}%`
const msx = (x: number) => `${fx(x, 1)} ms`

/** 击发耗时：第 1 发到最后一发之间的间隔逐个相加，拆段方式与 engine/ttk.ts 的 firingMs 一致（scripts/check.ts 核对） */
function firingText(w: Weapon, shots: number, total: number): string {
  if (shots <= 1) return '只开 1 发，没有射击间隔 = 0 ms'
  const terms = firingTerms(w, shots)
  const iv = (x: FireTerm) => `${msx(x.gap)}${x.rpm ? `（${fx(x.rpm, 1)} RPM）` : ''}`
  const m = w.mech
  if (m.type === 'scaled') {
    const k = terms.map((x) => fx(x.scale ?? 1, 2))
    const list = k.length > 6 ? `${k.slice(0, 6).join('、')}…之后都是 ${fx(m.sustained, 2)}` : k.join('、')
    return `逐发变速：${terms.length} 个间隔，每个 = ${msx(60000 / w.rpm)}（${fx(w.rpm, 1)} RPM）× 该发的倍率（依次 ${list}）= ${msx(total)}`
  }
  const label: Record<FireTerm['kind'], string> = {
    normal: '间隔',
    inner: `${m.type === 'burst' ? m.size : ''} 连发内间隔`,
    gap: '两轮之间',
    fast: `前 ${m.type === 'firstShots' ? m.count : ''} 发间隔`,
    later: '之后间隔',
    scaled: '',
  }
  const head = m.type === 'normal' ? `(${shots} 发 − 1) 个间隔：` : ''
  return `${head}${terms.map((x) => `${label[x.kind]} ${iv(x)} × ${x.n}`).join(' + ')} = ${msx(total)}`
}

/** 致死枪数：每发伤害怎么来、几枪打死 */
function btkText(w: Weapon, t: TtkResult, s: Settings): string {
  const d = s.distance
  const base = `伤害 ${fx(w.dmg, 2)} × 衰减 ${pct(t.rate)}`
  const pel = w.pellets > 1 ? ` × 命中弹丸 ${fx(pelletsHit(w, d), 1)}/${w.pellets}` : ''
  if (s.hit === 'oneHead') {
    const head = shotDamage(w, d, w.mult.head)
    if (t.btk <= 1) return `首发爆头：${base} × 头部 ${fx(w.mult.head, 2)}${pel} = ${fx(head)} ≥ ${s.hp} 血 → 1 枪`
    const body = shotDamage(w, d, w.mult.upper)
    return `首发爆头 ${fx(head)}（头部 ×${fx(w.mult.head, 2)}），之后每发打上胸 ${fx(body)}（×${fx(w.mult.upper, 2)}）→ ${s.hp} 血要 ${t.btk} 枪`
  }
  const [lab, mult] = s.hit === 'custom' ? ['部位期望倍率', expectedMult(w, s.dist)] as const : ['上胸', w.mult.upper] as const
  return `${base} × ${lab} ${fx(mult, 2)}${pel} = 每发 ${fx(t.perShot[0] ?? 0)} → ${s.hp} 血要 ${t.btk} 枪`
}

/** 把这把枪当前距离的实战 TTK 逐项代入数字（总数和每项的整数见上方 Breakdown） */
export function TtkFormula({ w, t, s, adsMs }: { w: Weapon; t: TtkResult; s: Settings; adsMs?: number | null }) {
  const meet = s.scene === 'meet'
  const rows: [string, string][] = [
    [
      '开镜时间',
      meet
        ? t.preMs > 0 ? `${msx(t.preMs)}：这套配装从举枪到完全开镜（按 dfttk 的操控速度曲线换算；握把、枪托等已先挑开镜最快的）` : '没有这把枪的开镜数据，按 0 计'
        : playOf(s) === 'hip'
          ? '腰射不开镜，不计'
          : `架枪已经开好镜，不计${adsMs != null ? `（这套开镜要 ${adsMs} ms，切到遭遇战才算进去）` : ''}`,
    ],
    ['扳机延迟', `${msx(t.triggerMs)}${t.triggerMs > 0 ? '：扣下扳机到第一发出膛' : ''}`],
    ['致死枪数', btkText(w, t, s)],
    ['开火发数', s.acc >= 100 ? `命中率 100%，开 ${t.shots} 发就够` : `${t.btk} 枪 ÷ 命中率 ${s.acc}% = ${fx((t.btk * 100) / s.acc, 2)}，向上取整 → ${t.shots} 发`],
    ['击发耗时', firingText(w, t.shots, t.firingMs)],
    ['飞行时间', s.distance > 0 ? `${s.distance} m ÷ 初速 ${fx(w.vel, 1)} m/s = ${msx(t.travelMs)}` : '0 m，没有飞行时间'],
  ]
  return (
    <div className="border border-line bg-soft/60 p-3">
      <p className="text-[15px] font-bold">{TTK_FORMULA[meet ? 'meet' : 'hold']}</p>
      <p className="text-xs text-mute">代入这把枪 {s.distance}m 的数字（上面算式取整到毫秒，个别项可能差 1 ms）：</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 mt-2 text-sm">
        {rows.map(([l, x]) => (
          <div key={l} className="contents">
            <dt className="text-mute whitespace-nowrap">{l}</dt>
            <dd className="num break-words">{x}</dd>
          </div>
        ))}
      </dl>
      {t.noKill && (
        <p className="text-sm text-acc font-semibold mt-2">
          {t.btk >= 300 ? '300 发也打不死' : `要开火 ${t.shots} 发，弹匣只有 ${w.mag} 发`}：一个弹匣内打不死。TTK 不算换弹，这个距离的数字没有意义，不参与排名。
        </p>
      )}
      {t.estimated && (
        <p className="text-xs text-mute mt-2">
          {w.pellets > 1 ? '霰弹枪的命中弹丸数是估算：一段射程内按全中，之后按 (一段射程 ÷ 距离)² 衰减。' : '自定义部位按每发期望伤害估算。'}
        </p>
      )}
    </div>
  )
}
