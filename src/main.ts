/*
 * 酒クエスト G2 — Even Hub アプリ
 *
 * 画面構成(576x288・テキスト/リストコンテナのみ):
 *   home   : タイトル + メニューリスト(デイリー/ジャンル/ステータス)
 *   quiz   : 問題文テキスト + 4択リスト
 *   answer : 正誤 + 正解 + 解説(タップで次へ)
 *   result : スコア + XP + 連続日数(タップでホームへ)
 *   status : レベル/XP/正答率(タップでホームへ)
 *
 * 操作: スワイプで選択移動(リストはファームウェアが処理) / タップで決定 / ダブルタップで終了
 */
import {
  waitForEvenAppBridge,
  TextContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  CreateStartUpPageContainer,
  RebuildPageContainer,
} from '@evenrealities/even_hub_sdk'
import { CATS, DIFF_NAMES, DIFF_XP, QUESTIONS, type Question } from './questions'
import { dailyQuestions, genreQuestions, shuffledChoices, qid, DAILY_SIZE } from './quiz'
import {
  loadState, saveState, flushSave, completeDaily, currentStreak,
  levelFromXp, todayStr, type SaveState,
} from './state'

const bridge = await waitForEvenAppBridge()
const state: SaveState = await loadState(bridge)

/* ---------- セッション ---------- */
type Screen = 'home' | 'difficulty' | 'quiz' | 'answer' | 'result' | 'status'
let screen: Screen = 'home'
let rendering = false // ブリッジ呼び出しを直列化(描画中の入力は無視)
let pendingCat: string | null = null // 難易度選択中のジャンル

interface Session {
  questions: Question[]
  cur: number
  ok: number
  xpGain: number
  isDaily: boolean
  correctIndex: number
}
let session: Session | null = null

const CAT_KEYS = Object.keys(CATS)

/* ---------- 描画ヘルパー ---------- */
function withTimeout<T>(p: Promise<T>, ms = 6000): Promise<T | null> {
  return Promise.race([p, new Promise<null>(r => setTimeout(() => r(null), ms))])
}

function fullText(content: string): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 288,
    borderWidth: 0, borderColor: 0, borderRadius: 0, paddingLength: 8,
    containerID: 1, containerName: 'main',
    content, isEventCapture: 1,
  })
}

async function rebuild(page: Partial<RebuildPageContainer>): Promise<void> {
  await withTimeout(bridge.rebuildPageContainer(new RebuildPageContainer(page)))
}

/* ---------- 画面: ホーム ---------- */
function homeItems(): string[] {
  const dailyDone = state.dailyDoneDate === todayStr()
  const streak = currentStreak(state)
  const daily = dailyDone
    ? '今日のいち杯 [済] 🔥' + streak
    : '今日のいち杯 (' + DAILY_SIZE + '問) 🔥' + streak
  const genres = CAT_KEYS.map(k => CATS[k].icon + ' ' + CATS[k].name)
  return [daily, ...genres, '■ ステータス']
}

function homeContainers() {
  const title = new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 44,
    borderWidth: 0, borderColor: 0, paddingLength: 6,
    containerID: 1, containerName: 'title',
    content: '酒クエスト  Lv.' + levelFromXp(state.xp) + '  XP ' + state.xp,
    isEventCapture: 0,
  })
  const items = homeItems()
  const list = new ListContainerProperty({
    xPosition: 0, yPosition: 44, width: 576, height: 244,
    borderWidth: 0, borderColor: 0, paddingLength: 2,
    containerID: 2, containerName: 'menu',
    isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({
      itemCount: items.length,
      itemWidth: 0,
      isItemSelectBorderEn: 1,
      itemName: items,
    }),
  })
  return { containerTotalNum: 2, textObject: [title], listObject: [list] }
}

async function showHome(): Promise<void> {
  screen = 'home'
  await rebuild(homeContainers())
}

/* ---------- 画面: 難易度選択(Web版と同様) ---------- */
const DIFF_ITEMS: Array<{ label: string; diff: number | null }> = [
  { label: '初級 ★', diff: 1 },
  { label: '中級 ★★', diff: 2 },
  { label: '上級 ★★★', diff: 3 },
  { label: '達人 ★★★★', diff: 4 },
  { label: 'おまかせミックス', diff: null },
]

async function showDifficulty(cat: string): Promise<void> {
  pendingCat = cat
  const title = new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 44,
    borderWidth: 0, borderColor: 0, paddingLength: 6,
    containerID: 1, containerName: 'title',
    content: CATS[cat].name + ' — 難易度を選ぼう',
    isEventCapture: 0,
  })
  const list = new ListContainerProperty({
    xPosition: 0, yPosition: 44, width: 576, height: 244,
    borderWidth: 0, borderColor: 0, paddingLength: 2,
    containerID: 2, containerName: 'diffs',
    isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({
      itemCount: DIFF_ITEMS.length,
      itemWidth: 0,
      isItemSelectBorderEn: 1,
      itemName: DIFF_ITEMS.map(d => d.label),
    }),
  })
  screen = 'difficulty'
  await rebuild({ containerTotalNum: 2, textObject: [title], listObject: [list] })
}

/* ---------- 画面: 出題 ---------- */
async function showQuestion(): Promise<void> {
  if (!session) return
  const q = session.questions[session.cur]
  const { texts, correctIndex } = shuffledChoices(q)
  session.correctIndex = correctIndex

  const head =
    'Q' + (session.cur + 1) + '/' + session.questions.length +
    '  ' + CATS[q.cat].icon + CATS[q.cat].name +
    '  [' + DIFF_NAMES[q.d] + ']' +
    (session.isDaily ? ' [デイリー]' : '') + '\n' + q.q

  const question = new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 128,
    borderWidth: 0, borderColor: 0, paddingLength: 6,
    containerID: 1, containerName: 'question',
    content: head, isEventCapture: 0,
  })
  const choices = new ListContainerProperty({
    xPosition: 0, yPosition: 128, width: 576, height: 160,
    borderWidth: 0, borderColor: 0, paddingLength: 2,
    containerID: 2, containerName: 'choices',
    isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({
      itemCount: texts.length,
      itemWidth: 0,
      isItemSelectBorderEn: 1,
      itemName: texts.map(t => t.slice(0, 64)),
    }),
  })
  screen = 'quiz'
  await rebuild({ containerTotalNum: 2, textObject: [question], listObject: [choices] })
}

/* ---------- 画面: 正誤+解説 ---------- */
async function showAnswer(selected: number): Promise<void> {
  if (!session) return
  const q = session.questions[session.cur]
  const correct = selected === session.correctIndex

  if (correct) {
    session.ok++
    state.totalOk++
    session.xpGain += DIFF_XP[q.d]
    state.xp += DIFF_XP[q.d]
    state.seen[qid(q)] = true // 正解済みとして記録(未正解の問題を優先出題するため)
  } else {
    state.totalNg++
  }
  saveState(bridge, state)

  const isLast = session.cur >= session.questions.length - 1
  const content =
    (correct ? '○ 正解!  +' + DIFF_XP[q.d] + 'XP' : '× 不正解…') + '\n' +
    'A. ' + q.c[0] + '\n' +
    '────────────\n' +
    q.exp + '\n\n' +
    (isLast ? '▶ タップで結果へ' : '▶ タップで次の問題へ')

  screen = 'answer'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
}

/* ---------- 画面: 結果 ---------- */
async function showResult(): Promise<void> {
  if (!session) return
  if (session.isDaily) {
    completeDaily(state)
    saveState(bridge, state)
  }
  const total = session.questions.length
  const streak = currentStreak(state)
  const heroMsg =
    session.ok === total ? '★ パーフェクト!' :
    session.ok >= total * 0.7 ? '● お見事!' :
    session.ok >= total * 0.4 ? '◐ まずまず!' : '△ これから!'

  const content =
    heroMsg + '\n' +
    '正解 ' + session.ok + '/' + total + '   +' + session.xpGain + 'XP\n' +
    '────────────\n' +
    'Lv.' + levelFromXp(state.xp) + '  (XP ' + state.xp + ')\n' +
    (session.isDaily ? '🔥 ' + streak + '日連続達成中!\n' : '') +
    '\n▶ タップでホームへ'

  screen = 'result'
  session = null
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
}

/* ---------- 画面: ステータス ---------- */
async function showStatus(): Promise<void> {
  const total = state.totalOk + state.totalNg
  const acc = total > 0 ? Math.round(state.totalOk / total * 100) : 0
  const content =
    '■ ステータス\n' +
    '────────────\n' +
    'レベル      Lv.' + levelFromXp(state.xp) + '\n' +
    'XP          ' + state.xp + '\n' +
    '連続日数    🔥' + currentStreak(state) + ' (最高 ' + state.bestStreak + ')\n' +
    '通算正解    ' + state.totalOk + '/' + total + ' (' + acc + '%)\n' +
    '制覇        ' + Object.keys(state.seen).length + '/' + QUESTIONS.length + '問\n' +
    '\n▶ タップでホームへ'
  screen = 'status'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
}

/* ---------- セッション開始 ---------- */
async function startDaily(): Promise<void> {
  session = {
    questions: dailyQuestions(todayStr()),
    cur: 0, ok: 0, xpGain: 0, isDaily: true, correctIndex: 0,
  }
  await showQuestion()
}

async function startGenre(cat: string, diff: number | null): Promise<void> {
  session = {
    questions: genreQuestions(cat, diff, state.seen),
    cur: 0, ok: 0, xpGain: 0, isDaily: false, correctIndex: 0,
  }
  await showQuestion()
}

/* ---------- 入力処理 ---------- */
async function handleHomeSelect(index: number): Promise<void> {
  if (index === 0) { await startDaily(); return }
  if (index >= 1 && index <= CAT_KEYS.length) { await showDifficulty(CAT_KEYS[index - 1]); return }
  await showStatus()
}

async function handleDifficultySelect(index: number): Promise<void> {
  if (!pendingCat) { await showHome(); return }
  const item = DIFF_ITEMS[index] ?? DIFF_ITEMS[DIFF_ITEMS.length - 1]
  await startGenre(pendingCat, item.diff)
}

async function handleTap(): Promise<void> {
  if (screen === 'answer' && session) {
    session.cur++
    if (session.cur >= session.questions.length) await showResult()
    else await showQuestion()
    return
  }
  if (screen === 'result' || screen === 'status') {
    await showHome()
  }
}

const unsubscribe = bridge.onEvenHubEvent(event => {
  void (async () => {
    // リスト選択(ホームのメニュー / 出題の選択肢)
    if (event.listEvent) {
      if (rendering) return
      rendering = true
      try {
        const idx = event.listEvent.currentSelectItemIndex ?? 0
        if (screen === 'home') await handleHomeSelect(idx)
        else if (screen === 'difficulty') await handleDifficultySelect(idx)
        else if (screen === 'quiz') await showAnswer(idx)
      } finally { rendering = false }
      return
    }

    if (event.sysEvent) {
      const type = event.sysEvent.eventType ?? 0
      if (type === 3) {
        // ダブルタップ → システム終了ダイアログ(キャンセル可能なので後始末はしない)
        void bridge.shutDownPageContainer(1)
        return
      }
      if (type === 0) {
        // シングルタップ(テキスト画面で次へ)
        if (rendering) return
        rendering = true
        try { await handleTap() } finally { rendering = false }
        return
      }
      if (type === 5) { await flushSave(bridge); return }   // バックグラウンドへ
      if (type === 6 || type === 7) {                        // 終了
        await flushSave(bridge)
        unsubscribe()
        return
      }
    }
  })()
})

/* ---------- 起動 ---------- */
const result = await withTimeout(
  bridge.createStartUpPageContainer(new CreateStartUpPageContainer(homeContainers())),
)
console.log('[sake-quest-g2] startup:', result === 0 ? 'success' : 'failed(' + String(result) + ')')

window.addEventListener('beforeunload', () => { void flushSave(bridge) })
