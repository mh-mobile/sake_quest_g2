# 酒クエスト G2

<img src="icon-24.png" width="48" alt="酒クエスト アイコン" align="left">

[酒クエスト](https://github.com/mh-mobile/sake_quest)（お酒の知識クイズ）の Even Realities G2 スマートグラス版。
Even Hub アプリとして動作し、グラスのタッチパッドだけで遊べます。

<br clear="left">

## スクリーンショット

グラス（576×288・モノクロ緑）の実表示です。

| ホーム | 出題 | 正解・解説 |
| --- | --- | --- |
| ![ホーム](docs/img/1_home.png) | ![出題](docs/img/2_quiz.png) | ![正解・解説](docs/img/3_answer.png) |
| **結果** | **まなぶ** | **用語集** |
| ![結果](docs/img/4_result.png) | ![まなぶ](docs/img/5_lesson.png) | ![用語集](docs/img/6_gloss.png) |

## 機能

- **今日のいち杯（デイリー5問）** — Web版と同じシード方式なので同じ日は同じ問題。連続日数（🔥ストリーク）を記録
- **ジャンル別クイズ** — 7ジャンル×難易度選択（初級〜達人/おまかせ）で10問出題。未正解の問題を優先（全202問）
- **正解→解説→次へ** — タイマーなし。解説をじっくり読めるグラス向け設計
- **まなぶ（きほんノート）** — 7ジャンルの入門レッスンをページ送りで読める
- **用語集** — 56語をグループ→用語→解説の3階層で。スワイプで前後の用語へ
- **図鑑** — 正解した問題が知識カードとして集まる。ジャンル別の収集数と全問制覇の進捗を表示
- **XP・レベル・ステータス** — 進捗は Even アプリ内に永続化

## 操作

| 操作 | 動作 |
| --- | --- |
| スワイプ上下 | メニュー/選択肢の移動 |
| タップ | 決定 / 次へ |
| ダブルタップ | ひとつ戻る（ホームでは終了確認） |

## 開発

```bash
npm install
npm run dev                     # http://localhost:5173
npx evenhub-simulator http://localhost:5173   # シミュレーターで確認
```

実機で試す（スマホのEven Hubアプリと同一Wi-Fi）:

```bash
# 開発サーバーはLANにバインド済み(vite.config.ts の host: true)
ipconfig getifaddr en0                        # MacのLAN IPを確認
npx evenhub qr --url http://<そのIP>:5173     # QRをEven Hubアプリでスキャン
```

つながらないときは: スマホとMacが同一Wi-Fiか、macOSのファイアウォールがnodeの受信を許可しているか、URLがlocalhostでなくLAN IPになっているかを確認してください。

## 構成

```
app.json           Even Hub マニフェスト
src/main.ts        画面遷移・入力・描画(576x288 テキスト/リストコンテナ)
src/questions.ts   問題データ(Web版から生成。編集はWeb版で行い再生成)
src/lessons.ts     きほんノート(Web版から生成)
src/glossary.ts    用語集(Web版から生成)
src/quiz.ts        出題ロジック(デイリーのシード付き乱数・未正解優先など)
src/state.ts       進捗の保存/読込(bridge localStorage・デバウンス書込)
```

### 問題データの再生成

問題の追加・修正は [Web版リポジトリ](https://github.com/mh-mobile/sake_quest) で行い、
`src/questions.ts` を生成し直してください（Web版 `index.html` の `QUESTIONS` / `CATS` を抽出）。

## ライセンス

MIT
