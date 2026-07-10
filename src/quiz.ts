/* 出題ロジック(Webアプリと同じシード付き乱数でデイリーを決定的に) */
import { QUESTIONS, type Question } from './questions'

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function seedFromStr(s: string): () => number {
  let h = 1779033703 ^ s.length
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

function seededShuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export const DAILY_SIZE = 5
export const SESSION_SIZE = 10 // Web版と同じ

/* 問題ID(Web版と同じ「カテゴリ+カテゴリ内の並び順」。データ末尾追加ならIDは安定) */
const QID = new Map<Question, string>()
{
  const counters: Record<string, number> = {}
  for (const q of QUESTIONS) {
    counters[q.cat] = (counters[q.cat] || 0) + 1
    QID.set(q, q.cat + counters[q.cat])
  }
}
export function qid(q: Question): string {
  return QID.get(q) ?? q.cat + '?'
}

/* Webアプリと同じシード("sake-daily-" + 日付)なので同じ日のデイリーは同じ問題 */
export function dailyQuestions(dateStr: string): Question[] {
  const rnd = seedFromStr('sake-daily-' + dateStr)
  return seededShuffle(QUESTIONS, rnd).slice(0, DAILY_SIZE)
}

/* ジャンル別クイズ(Web版と同様、難易度を選んで出題)。
   diff = 1〜4 でその難易度のみ、null で全難易度ミックス。
   Web版と同じく「まだ正解していない問題」を優先して選ぶ */
export function genreQuestions(cat: string, diff: number | null, seen: Record<string, true>): Question[] {
  const pool = QUESTIONS.filter(q => q.cat === cat && (diff == null || q.d === diff))
  const fresh = shuffle(pool.filter(q => !seen[qid(q)]))
  const done = shuffle(pool.filter(q => seen[qid(q)]))
  return shuffle(fresh.concat(done).slice(0, Math.min(SESSION_SIZE, pool.length)))
}

/* 選択肢をシャッフルして正解インデックスを返す */
export function shuffledChoices(q: Question): { texts: string[]; correctIndex: number } {
  const idx = shuffle([0, 1, 2, 3])
  return { texts: idx.map(i => q.c[i]), correctIndex: idx.indexOf(0) }
}
