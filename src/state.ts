/* 進捗の保存/読込。Even App の localStorage(ブリッジ経由)のみが永続化として信頼できる */
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'

export interface SaveState {
  xp: number
  totalOk: number
  totalNg: number
  streak: number
  bestStreak: number
  lastDailyDate: string | null
  dailyDoneDate: string | null
  seen: Record<string, true> // 正解済みの問題ID(Web版の図鑑と同じ基準)。未正解を優先出題する
}

export function defaultState(): SaveState {
  return {
    xp: 0,
    totalOk: 0,
    totalNg: 0,
    streak: 0,
    bestStreak: 0,
    lastDailyDate: null,
    dailyDoneDate: null,
    seen: {},
  }
}

const KEY = 'sakequest.state'

export async function loadState(bridge: EvenAppBridge): Promise<SaveState> {
  try {
    const raw = await bridge.getLocalStorage(KEY)
    if (raw) return Object.assign(defaultState(), JSON.parse(raw))
  } catch (e) { /* 破損時は初期化 */ }
  return defaultState()
}

/* BLEリンクを塞がないよう書込みはデバウンスし、flushSave で即時書込みできるようにする */
let pending: SaveState | null = null
let timer: ReturnType<typeof setTimeout> | null = null

export function saveState(bridge: EvenAppBridge, state: SaveState): void {
  pending = state
  if (timer) return
  timer = setTimeout(() => { timer = null; void flushSave(bridge) }, 1500)
}

export async function flushSave(bridge: EvenAppBridge): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (!pending) return
  const snapshot = JSON.stringify(pending)
  pending = null
  try { await bridge.setLocalStorage(KEY, snapshot) } catch (e) { /* 次回に持ち越し */ }
}

/* ---- 日付・レベル(Webアプリと同じ計算) ---- */
export function todayStr(): string {
  const d = new Date()
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0')
}
export function yesterdayStr(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0')
}

export function currentStreak(s: SaveState): number {
  if (!s.lastDailyDate) return 0
  if (s.lastDailyDate === todayStr() || s.lastDailyDate === yesterdayStr()) return s.streak
  return 0
}

export function completeDaily(s: SaveState): void {
  const t = todayStr()
  if (s.dailyDoneDate === t) return
  s.streak = (s.lastDailyDate === yesterdayStr()) ? s.streak + 1 : 1
  s.lastDailyDate = t
  s.dailyDoneDate = t
  if (s.streak > s.bestStreak) s.bestStreak = s.streak
}

export function levelFromXp(xp: number): number {
  let lv = 1
  while (lv < 99 && xp >= 80 * lv * (lv + 1) / 2) lv++
  return lv
}

/* レベルごとの称号(Web版と同じ) */
const TITLES = [
  'ほろ酔い見習い',     // Lv1
  '居酒屋ルーキー',     // Lv2
  '宅飲みの達人',       // Lv3
  'バーの常連',         // Lv4
  '利き酒師見習い',     // Lv5
  'テイスティング名人', // Lv6
  '醸造通',             // Lv7
  '酒博士',             // Lv8
  'マスターソムリエ',   // Lv9
  '伝説の酒仙',         // Lv10+
]
export function titleForLevel(lv: number): string {
  return TITLES[Math.min(lv, TITLES.length) - 1]
}
