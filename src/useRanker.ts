import { useEffect, useRef, useState } from 'react'
import type { RankResponse, Settings, Tune, Weapon } from './types'

/** 在 Web Worker 里跑排名；参数变化就发新请求，只采用最新一次的结果 */
export function useRanker(weapons: Weapon[], settings: Settings, tunes: Record<string, Tune>, curveIds: string[]) {
  const worker = useRef<Worker | null>(null)
  const seq = useRef(0)
  const [result, setResult] = useState<RankResponse | null>(null)

  useEffect(() => {
    const w = new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<RankResponse>) => {
      if (e.data.seq === seq.current) setResult(e.data)
    }
    worker.current = w
    return () => w.terminate()
  }, [])

  useEffect(() => {
    if (!worker.current || !weapons.length) return
    seq.current += 1
    worker.current.postMessage({ seq: seq.current, weapons, settings, tunes, curveIds })
  }, [weapons, settings, tunes, curveIds])

  return result
}
