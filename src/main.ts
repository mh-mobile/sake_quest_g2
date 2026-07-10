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
import { LESSONS } from './lessons'
import { GLOSSARY } from './glossary'
import {
  loadState, saveState, flushSave, defaultState, completeDaily, currentStreak,
  levelFromXp, titleForLevel, todayStr, type SaveState,
} from './state'

const bridge = await waitForEvenAppBridge()
const state: SaveState = await loadState(bridge)

/* ---------- セッション ---------- */
type Screen =
  | 'home' | 'difficulty' | 'quiz' | 'answer' | 'result' | 'status'
  | 'learnCats' | 'lesson'
  | 'glossGroups' | 'glossTerms' | 'glossDef'
  | 'zukanCats' | 'zukanCards'
  | 'resetConfirm' | 'resetDone'
let screen: Screen = 'home'
let rendering = false // ブリッジ呼び出しを直列化(描画中の入力は無視)
let pendingCat: string | null = null // 難易度選択中のジャンル

/* まなぶ/用語集/図鑑 のナビゲーション状態 */
let learnCat = ''
let lessonPage = 0
const GLOSS_GROUPS = [...new Set(GLOSSARY.map(e => e.g))]
let glossGroup = ''
let glossTermIdx = 0 // GLOSSARY全体でのインデックス
let zukanCat = ''
let zukanPage = 0
let zukanList: Question[] = []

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

/* 直近に描画したページ(バックグラウンド復帰時の再描画用) */
let lastPage: Partial<RebuildPageContainer> | null = null

async function rebuild(page: Partial<RebuildPageContainer>): Promise<void> {
  lastPage = page
  await withTimeout(bridge.rebuildPageContainer(new RebuildPageContainer(page)))
}

/* フォアグラウンド復帰時: 最後のページをそのまま再送して画面を復元する */
async function restoreLastPage(): Promise<void> {
  if (!lastPage) return
  await withTimeout(bridge.rebuildPageContainer(new RebuildPageContainer(lastPage)))
}

/* ---------- 画面: ホーム ---------- */
function homeItems(): string[] {
  const dailyDone = state.dailyDoneDate === todayStr()
  const streak = currentStreak(state)
  const daily = dailyDone
    ? '今日のいち杯 [済] 🔥' + streak
    : '今日のいち杯 (' + DAILY_SIZE + '問) 🔥' + streak
  const genres = CAT_KEYS.map(k => CATS[k].icon + ' ' + CATS[k].name)
  return [daily, ...genres, 'まなぶ (きほんノート)', '用語集', '図鑑', '■ ステータス']
}

function homeContainers() {
  const title = new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 44,
    borderWidth: 0, borderColor: 0, paddingLength: 6,
    containerID: 1, containerName: 'title',
    content: '酒クエスト  Lv.' + levelFromXp(state.xp) + ' ' + titleForLevel(levelFromXp(state.xp)) + '  XP ' + state.xp,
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
  screen = 'difficulty'
  await listScreen(
    CATS[cat].name + ' — 難易度を選ぼう',
    [...DIFF_ITEMS.map(d => d.label), '← ホームへ'],
    'diffs',
  )
}

/* ---------- 汎用: タイトル+リスト画面 ---------- */
async function listScreen(titleText: string, items: string[], listName: string): Promise<void> {
  const title = new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 44,
    borderWidth: 0, borderColor: 0, paddingLength: 6,
    containerID: 1, containerName: 'title',
    content: titleText, isEventCapture: 0,
  })
  const list = new ListContainerProperty({
    xPosition: 0, yPosition: 44, width: 576, height: 244,
    borderWidth: 0, borderColor: 0, paddingLength: 2,
    containerID: 2, containerName: listName,
    isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({
      itemCount: items.length,
      itemWidth: 0,
      isItemSelectBorderEn: 1,
      itemName: items.map(t => t.slice(0, 64)),
    }),
  })
  await rebuild({ containerTotalNum: 2, textObject: [title], listObject: [list] })
}

/* ---------- 画面: まなぶ(きほんノート) ---------- */
async function showLearnCats(): Promise<void> {
  screen = 'learnCats'
  const items = CAT_KEYS.map(k => CATS[k].name + 'のきほん (' + (LESSONS[k]?.length ?? 0) + 'ページ)')
  await listScreen('まなぶ — きほんノート', [...items, '← ホームへ'], 'learncats')
}

async function showLesson(): Promise<void> {
  const pages = LESSONS[learnCat] ?? []
  const p = pages[lessonPage]
  if (!p) { await showLearnCats(); return }
  const isLast = lessonPage >= pages.length - 1
  const content =
    CATS[learnCat].name + 'のきほん ' + (lessonPage + 1) + '/' + pages.length + '\n' +
    '────────────\n' +
    (lessonPage + 1) + '. ' + p.t + '\n' +
    p.b + '\n\n' +
    (isLast ? '▶ タップで一覧へ (スワイプで前ページ)' : '▶ タップで次ページ')
  screen = 'lesson'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
}

/* ---------- 画面: 用語集 ---------- */
async function showGlossGroups(): Promise<void> {
  screen = 'glossGroups'
  const items = GLOSS_GROUPS.map(g => g + ' (' + GLOSSARY.filter(e => e.g === g).length + '語)')
  await listScreen('用語集 (全' + GLOSSARY.length + '語)', [...items, '← ホームへ'], 'glossgroups')
}

async function showGlossTerms(): Promise<void> {
  screen = 'glossTerms'
  const terms = GLOSSARY.filter(e => e.g === glossGroup).map(e => e.t)
  await listScreen('用語集 — ' + glossGroup, [...terms, '← もどる'], 'glossterms')
}

async function showGlossDef(): Promise<void> {
  const e = GLOSSARY[glossTermIdx]
  if (!e) { await showGlossTerms(); return }
  const group = GLOSSARY.filter(x => x.g === e.g)
  const pos = group.indexOf(e)
  const content =
    e.g + ' ' + (pos + 1) + '/' + group.length + '\n' +
    '■ ' + e.t + '\n' +
    '────────────\n' +
    e.def + '\n\n' +
    '▶ タップで一覧へ (スワイプで前後の用語)'
  screen = 'glossDef'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
}

/* ---------- 画面: 図鑑 ---------- */
function zukanCollected(cat: string): Question[] {
  return QUESTIONS.filter(q => q.cat === cat && state.seen[qid(q)])
}

async function showZukanCats(): Promise<void> {
  screen = 'zukanCats'
  const items = CAT_KEYS.map(k => {
    const total = QUESTIONS.filter(q => q.cat === k).length
    return CATS[k].name + '  ' + zukanCollected(k).length + '/' + total
  })
  const got = Object.keys(state.seen).length
  await listScreen('図鑑 (' + got + '/' + QUESTIONS.length + ')', [...items, '← ホームへ'], 'zukancats')
}

async function showZukanCards(): Promise<void> {
  const q = zukanList[zukanPage]
  if (!q) {
    // 未収集: 案内だけ表示
    const content =
      CATS[zukanCat].name + 'の図鑑\n' +
      '────────────\n' +
      'まだカードがありません。\nクイズで正解すると知識カードが集まります。\n\n' +
      '▶ タップで一覧へ'
    screen = 'zukanCards'
    await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
    return
  }
  const isLast = zukanPage >= zukanList.length - 1
  const content =
    CATS[zukanCat].name + 'の図鑑 ' + (zukanPage + 1) + '/' + zukanList.length +
    '  [' + DIFF_NAMES[q.d] + ']\n' +
    'Q. ' + q.q + '\n' +
    'A. ' + q.c[0] + '\n' +
    '────────────\n' +
    q.exp + '\n\n' +
    (isLast ? '▶ タップで一覧へ (スワイプで前カード)' : '▶ タップで次のカード')
  screen = 'zukanCards'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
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

  // セッション前後のレベルを比較(獲得XPを引けば開始時のXP)
  const afterLv = levelFromXp(state.xp)
  const beforeLv = levelFromXp(state.xp - session.xpGain)
  const levelUpLine = afterLv > beforeLv
    ? '🎉 レベルアップ! Lv.' + beforeLv + ' → Lv.' + afterLv + '\n称号:' + titleForLevel(afterLv) + '\n'
    : 'Lv.' + afterLv + ' ' + titleForLevel(afterLv) + '  (XP ' + state.xp + ')\n'

  const content =
    heroMsg + '\n' +
    '正解 ' + session.ok + '/' + total + '   +' + session.xpGain + 'XP\n' +
    '────────────\n' +
    levelUpLine +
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
    '称号        ' + titleForLevel(levelFromXp(state.xp)) + '\n' +
    'XP          ' + state.xp + '\n' +
    '連続日数    🔥' + currentStreak(state) + ' (最高 ' + state.bestStreak + ')\n' +
    '通算正解    ' + state.totalOk + '/' + total + ' (' + acc + '%)\n' +
    '制覇        ' + Object.keys(state.seen).length + '/' + QUESTIONS.length + '問\n' +
    '\n▶ タップでホームへ  /  スワイプで進捗リセット'
  screen = 'status'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(content)] })
}

/* ---------- 画面: 進捗リセット(確認) ---------- */
async function showResetConfirm(): Promise<void> {
  screen = 'resetConfirm'
  await listScreen(
    '⚠ 進捗をリセット(元に戻せません)',
    ['← やめる(戻る)', 'すべて消す'],
    'reset',
  )
}

async function showResetDone(): Promise<void> {
  screen = 'resetDone'
  await rebuild({ containerTotalNum: 1, textObject: [fullText(
    '✓ 進捗をリセットしました\n' +
    '────────────\n' +
    'レベル・XP・図鑑・連続日数をすべて初期化しました。\n\n' +
    '▶ タップでホームへ',
  )] })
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
  const rest = index - CAT_KEYS.length - 1 // 0=まなぶ, 1=用語集, 2=図鑑, 3=ステータス
  if (rest === 0) { await showLearnCats(); return }
  if (rest === 1) { await showGlossGroups(); return }
  if (rest === 2) { await showZukanCats(); return }
  await showStatus()
}

async function handleListSelect(idx: number): Promise<void> {
  if (screen === 'home') { await handleHomeSelect(idx); return }
  if (screen === 'difficulty') { await handleDifficultySelect(idx); return }
  if (screen === 'quiz') { await showAnswer(idx); return }

  if (screen === 'learnCats') {
    if (idx >= CAT_KEYS.length) { await showHome(); return }
    learnCat = CAT_KEYS[idx]
    lessonPage = 0
    await showLesson()
    return
  }
  if (screen === 'glossGroups') {
    if (idx >= GLOSS_GROUPS.length) { await showHome(); return }
    glossGroup = GLOSS_GROUPS[idx]
    await showGlossTerms()
    return
  }
  if (screen === 'glossTerms') {
    const terms = GLOSSARY.filter(e => e.g === glossGroup)
    if (idx >= terms.length) { await showGlossGroups(); return }
    glossTermIdx = GLOSSARY.indexOf(terms[idx])
    await showGlossDef()
    return
  }
  if (screen === 'zukanCats') {
    if (idx >= CAT_KEYS.length) { await showHome(); return }
    zukanCat = CAT_KEYS[idx]
    zukanList = zukanCollected(zukanCat)
    zukanPage = 0
    await showZukanCards()
    return
  }
  if (screen === 'resetConfirm') {
    if (idx === 1) {
      // すべて消す: 状態を初期化して即時保存
      Object.assign(state, defaultState())
      saveState(bridge, state)
      await flushSave(bridge)
      await showResetDone()
    } else {
      await showStatus() // やめる
    }
    return
  }
}

async function handleDifficultySelect(index: number): Promise<void> {
  if (!pendingCat || index >= DIFF_ITEMS.length) { await showHome(); return }
  await startGenre(pendingCat, DIFF_ITEMS[index].diff)
}

async function handleTap(): Promise<void> {
  if (screen === 'answer' && session) {
    session.cur++
    if (session.cur >= session.questions.length) await showResult()
    else await showQuestion()
    return
  }
  if (screen === 'result' || screen === 'status' || screen === 'resetDone') { await showHome(); return }

  if (screen === 'lesson') {
    const pages = LESSONS[learnCat] ?? []
    if (lessonPage >= pages.length - 1) { await showLearnCats(); return }
    lessonPage++
    await showLesson()
    return
  }
  if (screen === 'glossDef') { await showGlossTerms(); return }
  if (screen === 'zukanCards') {
    if (zukanPage >= zukanList.length - 1) { await showZukanCats(); return }
    zukanPage++
    await showZukanCards()
    return
  }
}

/* ダブルタップ = ひとつ戻る(ホームでは終了ダイアログ)。
   誤ってカテゴリやクイズに入ってもすぐ抜けられる */
async function goBack(): Promise<void> {
  switch (screen) {
    case 'difficulty':
      await showHome(); break
    case 'quiz':
    case 'answer': {
      const wasDaily = session?.isDaily
      session = null // セッション中断(回答済み分のXPは保持)
      if (!wasDaily && pendingCat) await showDifficulty(pendingCat)
      else await showHome()
      break
    }
    case 'result':
    case 'status':
    case 'resetDone':
    case 'learnCats':
    case 'glossGroups':
    case 'zukanCats':
      await showHome(); break
    case 'resetConfirm': await showStatus(); break
    case 'lesson':      await showLearnCats(); break
    case 'glossDef':    await showGlossTerms(); break
    case 'glossTerms':  await showGlossGroups(); break
    case 'zukanCards':  await showZukanCats(); break
    default: break
  }
}

/* スワイプ(テキスト画面のページ送り/戻し): 1=上スワイプ(前へ), 2=下スワイプ(次へ) */
async function handleSwipe(dir: number): Promise<void> {
  const delta = dir === 1 ? -1 : 1
  if (screen === 'status') { await showResetConfirm(); return }
  if (screen === 'lesson') {
    const pages = LESSONS[learnCat] ?? []
    const next = lessonPage + delta
    if (next < 0 || next >= pages.length) return
    lessonPage = next
    await showLesson()
    return
  }
  if (screen === 'glossDef') {
    const terms = GLOSSARY.filter(e => e.g === glossGroup)
    const pos = terms.findIndex(e => GLOSSARY.indexOf(e) === glossTermIdx)
    const next = pos + delta
    if (next < 0 || next >= terms.length) return
    glossTermIdx = GLOSSARY.indexOf(terms[next])
    await showGlossDef()
    return
  }
  if (screen === 'zukanCards') {
    const next = zukanPage + delta
    if (next < 0 || next >= zukanList.length) return
    zukanPage = next
    await showZukanCards()
    return
  }
}

const unsubscribe = bridge.onEvenHubEvent(event => {
  void (async () => {
    // リスト選択(ホームのメニュー / 出題の選択肢)
    if (event.listEvent) {
      if (rendering) return
      rendering = true
      try {
        await handleListSelect(event.listEvent.currentSelectItemIndex ?? 0)
      } finally { rendering = false }
      return
    }

    // テキスト画面でのスワイプ(ページ送り/戻し)
    if (event.textEvent) {
      if (rendering) return
      rendering = true
      try {
        await handleSwipe(event.textEvent.eventType ?? 0)
      } finally { rendering = false }
      return
    }

    if (event.sysEvent) {
      const type = event.sysEvent.eventType ?? 0
      if (type === 3) {
        // ダブルタップ: ホームでは終了ダイアログ、それ以外は「ひとつ戻る」
        if (screen === 'home') {
          void bridge.shutDownPageContainer(1) // キャンセル可能なので後始末はしない
          return
        }
        if (rendering) return
        rendering = true
        try { await goBack() } finally { rendering = false }
        return
      }
      if (type === 0) {
        // シングルタップ(テキスト画面で次へ)
        if (rendering) return
        rendering = true
        try { await handleTap() } finally { rendering = false }
        return
      }
      if (type === 4) {                                      // フォアグラウンド復帰 → 画面を復元
        if (rendering) return
        rendering = true
        try { await restoreLastPage() } finally { rendering = false }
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
lastPage = homeContainers()
const result = await withTimeout(
  bridge.createStartUpPageContainer(new CreateStartUpPageContainer(lastPage)),
)
console.log('[sake-quest-g2] startup:', result === 0 ? 'success' : 'failed(' + String(result) + ')')

window.addEventListener('beforeunload', () => { void flushSave(bridge) })
