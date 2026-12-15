import {
  CartesianGrid, Legend, Line, LineChart, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { DIMS, DIM_LABEL, type Ranked } from '../types'

export interface Series {
  key: string
  name: string
  color: string
  dashed?: boolean
}

const axis = { fontSize: 12, fill: '#5f655f' }

/** 距离-TTK 折线图：rows 形如 { d, [key]: ttk } */
export function TtkChart({ rows, series, distance, height = 320 }: {
  rows: Record<string, number | null>[]
  series: Series[]
  distance: number
  height?: number
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke="#ebebe5" vertical={false} />
        <XAxis dataKey="d" type="number" domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tick={axis} unit="m" />
        <YAxis tick={axis} width={62} unit="ms" domain={[0, 'auto']} />
        <Tooltip
          labelFormatter={(d) => `${d} 米`}
          formatter={(v: number, name: string) => [`${v} ms`, name]}
          contentStyle={{ border: '1px solid #e2e2dc', borderRadius: 2, fontSize: 13 }}
        />
        <ReferenceLine x={distance} stroke="#f0532d" strokeDasharray="4 4" label={{ value: `${distance}m`, position: 'top', fill: '#f0532d', fontSize: 12 }} />
        {series.map((s) => (
          <Line
            key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2.2}
            strokeDasharray={s.dashed ? '6 4' : undefined} dot={false} isAnimationActive={false} type="linear"
          />
        ))}
        <Legend wrapperStyle={{ fontSize: 13 }} iconType="plainline" />
      </LineChart>
    </ResponsiveContainer>
  )
}

/** 5 维归一化得分雷达图 */
export function ScoreRadar({ items }: { items: { r: Ranked; name: string; color: string }[] }) {
  const data = DIMS.map((k) => {
    const row: Record<string, number | string> = { dim: DIM_LABEL[k] }
    items.forEach((it) => (row[it.r.id] = Math.round(it.r.sub[k])))
    return row
  })
  return (
    <ResponsiveContainer width="100%" height={320}>
      <RadarChart data={data} outerRadius="72%" margin={{ top: 8, right: 24, bottom: 8, left: 24 }}>
        <PolarGrid stroke="#e2e2dc" />
        <PolarAngleAxis dataKey="dim" tick={{ fontSize: 13, fill: '#16191a' }} />
        <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
        {items.map((it) => (
          <Radar
            key={it.r.id} dataKey={it.r.id} name={it.name} stroke={it.color} fill={it.color}
            fillOpacity={0.08} strokeWidth={2} isAnimationActive={false}
          />
        ))}
        <Tooltip contentStyle={{ border: '1px solid #e2e2dc', borderRadius: 2, fontSize: 13 }} />
        <Legend wrapperStyle={{ fontSize: 13 }} iconType="plainline" />
      </RadarChart>
    </ResponsiveContainer>
  )
}
