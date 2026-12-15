/// <reference lib="webworker" />
import type { RankRequest } from '../types'
import { rank } from './rank'

self.onmessage = (e: MessageEvent<RankRequest>) => {
  self.postMessage(rank(e.data))
}
