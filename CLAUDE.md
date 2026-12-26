# CLAUDE.md — このリポジトリでの作業ルール

余っている食材（全角カタカナ）から料理を探すWebアプリ。返答・コメント・ドキュメント・コミットメッセージは日本語で書く。

## 構成

ビルドなし・依存パッケージなしの静的サイト（HTML / CSS / 素のJS、ES Modules）。

| ファイル | 役割 |
| --- | --- |
| `index.html` | 検索画面と追加画面（追加画面は `hidden` で切り替え） |
| `plan.html`・`shopping.html`・`cooked.html` | 献立・買い物メモ・作った記録の画面。入口のJSは同じ名前の `js/plan.js` など |
| `manifest.webmanifest`・`sw.js`・`icons/` | ホーム画面に入れる設定と、電波がなくても使うための Service Worker |
| `css/style.css` | 見た目 |
| `js/main.js` | 画面の操作・検索欄の入力チェック（読み替え）・結果の表示（50件ずつ・全部使う料理への絞り込み） |
| `js/recipeRules.js` | 受け付ける形の判定：食材名は `^[ァ-ヶー]+$`、料理名・材料名に半角カンマ・改行は不可。検索・追加・保存がすべてここを使う |
| `js/recipeData.js` | CSVを `fetch` で読み、`Map<食材名, Set<料理名>>` を作る（`Set` は入れた順＝CSVの順を保つ） |
| `js/ingredientSuggestions.js` | 入力候補（ARIAコンボボックス：表示・↑↓/Enter/Esc・選択）。検索欄と追加画面の材料名の2か所で使う。見た目は `.suggestions` クラス |
| `js/recipeSearch.js` | `RecipeSearch` クラス：検索・入力候補の絞り込み・追加データの検証と反映。区切り文字とひらがな→カタカナ変換もここ |
| `js/recipeEditor.js` | 追加画面：追加・直す・消す・ファイルへの書き出し／読み込み |
| `js/preferences.js` | お気に入り（`recipeWeb.favorites.v1`）と最近の検索（`recipeWeb.recentSearches.v1`）。どちらも文字列の配列で、壊れていたら空として扱う |
| `js/recipeStorage.js` | 追加レシピを `localStorage`（キー `recipeWeb.additionalRecipes.v1`）に保存・復元。書き出しファイルの形式（`format: "recipe-search-system/additional-recipes"`, `version: 1`）もここ |
| `js/shoppingStorage.js` | 献立・買い物・在庫・作った記録を IndexedDB（`recipeWeb.shopping` 版3）に保存。書き出し・読み込みもここ |
| `js/ingredientCategory.js` | 食材を売り場の分類（野菜・果物、肉 など）に分ける |
| `js/ingredientMatching.js`・`js/recipeSuggestion.js` | 在庫の食材名とCSVの食材名の対応づけと、料理の提案 |
| `js/common.js` | 献立・買い物メモ・作った記録で共通の、お知らせ・日付・ボタンの処理 |
| `js/dataMerge.js` | 今の記録と読み込んだ記録の合わせ方（計算だけ）。記録を消すときは `deletions` に印を残し、自動の読み書きで戻らないようにする |
| `js/folderSync.js`・`js/folderPanel.js` | PC版のChrome・Edgeで、選んだフォルダの `recipe-data.json` と自動で読み書きする。フォルダは別のDB `recipeWeb.folder` に覚える |
| `data/ingredient_recipes.csv` | 元データ。1行目は必ず `食材名,料理名` |
| `tools/enrich-ingredients.js` | 料理名に書かれた材料をCSVに足す道具。引数なしで数えるだけ、`--explain` で全件、`--write` で書き込み。CSVを足したら一度流し、`--explain` で誤りを見直す |
| `data/ingredient_aliases.csv` | 読み替え表。1行目は `別名,食材名`。行き先は登録済みの食材名、別名は食材名そのものと重ならないこと（テストで確かめる） |

- 追加したレシピはCSVには書き戻さず、その端末のブラウザーにだけ保存する。`RecipeSearch` はCSVの表（`baseRecipes`）を別に持ち、追加分を消したり直したりしたら `setAdditions()` で作り直す。
- 料理名・材料名に半角カンマや改行は入れられない（CSVと保存形式を壊さないため）。この判定は `recipeRules.js` の `hasForbiddenChars()` にまとめてある。
- `fetch` を使うので `file://` では動かない。ローカルサーバー経由で開く。
- JSファイルを足したら、使うページ（HTML）の `modulepreload` と `sw.js` の `APP_FILES` にも足す（並べて読み込む・電波がなくても使うため）。CSVやアイコンも `APP_FILES` に入れる。どちらもテストで確かめている。
- `sw.js` はネット優先（取れない・3秒返事がないときは保存分）。登録は `js/serviceWorker.js` にあり、全ページから呼ぶ。保存するファイルの一覧を変えたら `CACHE_NAME` の数字を上げる。

## 動かし方・確認

```powershell
# リポジトリ直下で
python -m http.server 8000
# → http://localhost:8000/ を開く
```

自動テストは `npm test`（Node.js 22 以上の標準機能だけで動く。依存パッケージなし）。`tests/` にあり、PR ごとに GitHub Actions でも動く。
画面の操作はテストしていないので、変更したら実際にブラウザーで開き、少なくとも次を確かめてから「完了」と言う。確かめていないことは、確かめていないと書く。

- CSVが読み込まれ、検索欄が使えるようになる
- 例：「キャベツ」で結果が出る／ひらがな・空欄で案内が出る
- レシピを追加 → 再読み込みしても残っている
- スマホ幅（375px程度）で崩れない
- コンソールにエラーが出ていない

## 進め方

1. **main で直接作業しない。** 作業ごとにブランチ（`feature/…`、`fix/…`、`docs/…`、`chore/…`）を切り、GitHub で PR にしてから main に入れる。
2. **小さな修正以外は、コードの前に方針を1枚書く。** `docs/plans/YYYY-MM-DD-内容.md` に「作るもの・作らないもの・完成の基準・影響する画面やデータ」を書き、私が読んでOKを出してから実装する。
3. 方針を書いたら、実装に入る前に自分で一度評価する（抜け・矛盾・スマホ幅・アクセシビリティの考慮漏れ）。
4. コミットメッセージは「何を」より「なぜ」を書く。
5. 既存コードの書き方に合わせる：日本語コメント、4スペースインデント、ダブルクォート、画面の文言は利用者向けのやさしい日本語。

## 必ず確認してから行うこと

- `git push`、PR の作成、main へのマージ
- 依存パッケージ・ビルドツール・外部CDNの追加（今は「依存なし」を保っている）
- `data/ingredient_recipes.csv` の形式変更や大量の書き換え
- `localStorage`・IndexedDB の名前や保存形式の変更（既存利用者の追加データが読めなくなる。変えるなら移行処理も考える）
- ファイルの削除

## やってはいけないこと

- 秘密情報（APIキー・トークン・パスワード・`.env*`）をコミットしない。
- `git commit --no-verify` などでチェックを飛ばさない。
- ユーザー入力を `innerHTML` で画面に入れない。`textContent` を使う。
