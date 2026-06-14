# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Project Does

**Figma Plugin + Local Implementation Bridge**: A Figma Dev Mode plugin that selects a node, generates an implementation plan (enriched with FigmaToCode HTML/CSS output), sends it to a local NestJS server via WebSocket, and the server spawns `claude` CLI to implement the code — streaming output back to the plugin UI in real time.

```
[Figma Dev Mode] → select node
  → code.ts: buildPlan() generates plan + custom HTML/CSS (customHtmlMain)
      ├─ illustration/icon vector clusters collapsed into <img>
      └─ IMAGE-fill nodes exported to real files (matching <img src>)
  → Plugin UI: user enters cwd + branch, clicks "Implement"
  → WebSocket (ws://localhost:38756)
  → NestJS ImplementGateway → ExecutorService
  → spawn('claude --print "{prompt}" --output-format stream-json')
  → stdout streamed back to Plugin UI
```

## Commands

```bash
bun run dev          # plugin (esbuild --watch) + UI (vite --watch) + server (nest --watch) concurrently
bun run build        # esbuild: plugin/code.ts → dist/code.js + vite: ui/ → ui-dist/index.html
bun run ui:build     # vite build only (ui/ → ui-dist/index.html)
bun run ui:dev       # vite build --watch (UI only)
bun run watch        # esbuild --watch (plugin main thread only)
bun run typecheck    # tsc --noEmit for both tsconfig.json and tsconfig.ui.json
bun run server:dev   # NestJS watch only
bun run server:build # NestJS production build
bun run lint         # ESLint
```

## Project Structure

```
figma-plugin-test/
├── plugin/              # Figma plugin main thread（esbuild → dist/code.js）
│   ├── code.ts          # Figma plugin main thread (runs inside Figma sandbox)
│   ├── customHtmlMain.ts # 独自 htmlMain（FigmaToCode htmlMain のフォーク／HTML モード専用）
│   │                     #   イラスト・アイコン・IMAGE フィルを <img> に集約しエクスポート
│   ├── pureGraphic.ts   # 純粋グラフィック部分木（flatten-root）の検出
│   ├── imageUtils.ts    # 画像ユーティリティ共通（base64 / ファイル名）。code.ts と共有
│   ├── ftc/             # FigmaToCode 仮想パッケージの型スタブ（tsc 用）
│   │   ├── nodesToJSON.d.ts
│   │   ├── htmlMain.d.ts
│   │   └── htmlBuilders.d.ts # vendor/ftcBuilders.ts の型宣言
│   └── vendor/
│       └── ftcBuilders.ts # FigmaToCode ビルダー群バレル（esbuild 専用 / tsc 対象外）
├── dist/                # プラグイン本体ビルド出力 dist/code.js（gitignore 対象）
├── manifest.json        # Figma plugin config (editorType: dev, capability: inspect)
│                        #   "main": "dist/code.js" / "ui": "ui-dist/index.html" ← ビルド出力
├── esbuild.plugin.mjs   # Build script: bundles plugin/code.ts → dist/code.js (IIFE)
├── vite.config.ts       # Vite build config for React UI (ui/ → ui-dist/)
├── tsconfig.json        # plugin/ 用型チェック設定（JSX なし、Figma sandbox 向け）
├── tsconfig.ui.json     # ui/ 用型チェック設定（React/JSX, DOM lib）
├── ui/                  # React UI ソース（Vite でビルド → ui-dist/index.html）
│   ├── index.html       # Vite エントリ HTML（<div id="root">）
│   ├── main.tsx         # ReactDOM.createRoot(...)
│   ├── App.tsx          # ルートコンポーネント・状態オーケストレーション
│   ├── index.css        # グローバルスタイル（CSS 変数ベースのダークテーマ）
│   ├── types.ts         # shared 型の再エクスポート + UI ローカル型
│   ├── vite-env.d.ts    # Vite クライアント型（CSS import 等）
│   ├── hooks/
│   │   ├── usePluginMessages.ts  # code.ts ↔ UI postMessage 受信フック
│   │   ├── useWebSocket.ts       # WebSocket ライフサイクル・ログ状態管理
│   │   └── useTimer.ts           # 経過時間タイマー
│   └── components/
│       ├── Header.tsx            # ノード type バッジ + ノード名
│       ├── CwdInput.tsx          # 作業ディレクトリ入力
│       ├── BranchInput.tsx       # ブランチ名入力
│       ├── ImageList.tsx         # エクスポート済み画像サムネイル一覧
│       ├── PlanSection.tsx       # プラン textarea
│       ├── ActionRow.tsx         # プラン生成 + 実装ボタン
│       ├── OutputSection.tsx     # ステータス・タイマー・CLAUDE/DBG ログ
│       └── StdinSection.tsx      # Claude stdin 入力（実行中のみ表示）
├── ui-dist/             # Vite ビルド出力（gitignore 対象）
│   └── index.html       # vite-plugin-singlefile で全アセットインライン化
├── shared/src/index.ts  # Shared types between plugin ↔ server
└── server/src/
    ├── implement/
    │   ├── implement.gateway.ts   # WebSocket gateway on port 38756
    │   └── implement.service.ts   # Builds Claude prompt from ImplementRequest
    └── executor/
        └── executor.service.ts    # Spawns claude CLI, parses stream-json, streams output
```

## Architecture Details

### Plugin main thread (`code.ts`)

- Runs inside Figma's sandboxed JS environment; `figma` global is always available.
- **HTML/CSS generation**: On "Generate Plan", calls `nodesToJSON()` (Figma's `exportAsync({ format: "JSON_REST_V1" })` internally) then **`customHtmlMain()`** (独自実装) to produce HTML + collected images, which are appended to the plan text. See [Custom HTML generation](#custom-html-generation-customhtmlmaints).
- `buildPlan()` returns `{ plan, images }`; images flow into `PLAN_GENERATED.images` so the `<img src>` filenames match the exported assets sent to the server/Claude.
- `buildPlan()` is async because of the async Figma API calls (`exportAsync`).
- Persists `cwd` and `branch` across sessions via `figma.clientStorage`.

### Build system

Two independent build pipelines:

**Plugin main thread**: esbuild bundles `plugin/code.ts` and all its imports (including FigmaToCode backend) into a single IIFE `dist/code.js`. Plain `tsc` is not used for compilation because `module: "none"` cannot resolve imports.

**Plugin UI**: Vite (with `@vitejs/plugin-react-swc`) compiles `ui/` → `ui-dist/index.html`. `vite-plugin-singlefile` inlines all CSS and JS into the single HTML file so Figma can load it as a local file.

**Virtual package pattern** for FigmaToCode imports in `plugin/code.ts`:
- TypeScript sees → `plugin/ftc/*.d.ts` (clean typed declarations, no type errors)
- esbuild sees → actual FigmaToCode source via `alias` in `esbuild.plugin.mjs`

```javascript
// esbuild.plugin.mjs aliases
'figmatocode/nodesToJSON'  → third_party/FigmaToCode/packages/backend/src/altNodes/jsonNodeConversion.ts
'figmatocode/htmlMain'     → third_party/FigmaToCode/packages/backend/src/html/htmlMain.ts
'figmatocode/htmlBuilders' → plugin/vendor/ftcBuilders.ts   ← customHtmlMain.ts が使うビルダー群バレル
'types'                    → third_party/FigmaToCode/packages/types/src/index.ts
```

To add a new FigmaToCode import: ① add an esbuild `alias` in `esbuild.plugin.mjs`, ② add a matching `paths` entry + `.d.ts` stub in `plugin/ftc/`, ③ keep the real source out of tsc (`third_party` / `plugin/vendor` are in `tsconfig.json` `exclude`).

`react`/`react-dom` are marked `external` — they appear only as string literals in FigmaToCode's generated output, not as real imports.

### React UI (`ui/`)

State management uses pure React hooks — no Redux/Zustand.

**Custom hooks:**
- `usePluginMessages` — `window.addEventListener('message', ...)` でcode.tsからのメッセージを受信。**`window.onmessage =` は使わない** (Figma ランタイムに上書きされる恐れあり)。
- `useWebSocket` — WebSocket ライフサイクル管理。`useRef<WebSocket>` でソケットを保持（state にしない）。
- `useTimer` — `useRef` で interval/startTime を管理（stale closure 回避）。

**Vite の `vite build --watch` を使う理由**: Figma プラグインの UI は `file://` で読み込まれるため、`vite dev` のサーバー URL は使えない。`vite build --watch` はファイル変更のたびに `ui-dist/index.html` を再生成する。

### WebSocket protocol

Types live in `shared/src/index.ts`. Plugin UI → Server: `ImplementRequest` (plan, nodeId, cwd, branch, fileKey). Server → Plugin UI: `ServerMessage` union (connected | output | done | stopped | error).

### Server (`server/`)

- NestJS app. HTTP on port 3000 (`/health`), WebSocket on port 38756.
- `ExecutorService.execute()` runs `git checkout` (or `git checkout -b`) before spawning claude.
- Claude is invoked as: `claude --print "{prompt}" --output-format stream-json --verbose`
- `stream-json` output is parsed line-by-line: `assistant` events → text/tool_use blocks are streamed; `thinking` blocks are filtered; `tool_result` lines are shown truncated.
- On macOS, opens a Terminal.app window tailing `/tmp/claude-figma-output.log` for full ANSI output.

### Prompt construction (`implement.service.ts`)

```
You are a frontend engineer implementing a React component from a Figma design.

Node information: name / type / id
{plan}   ← includes layout, fills, children tree, FigmaToCode HTML/CSS

Please implement the component now. Follow the existing project conventions.
```

### FigmaToCode settings (`code.ts: FTC_SETTINGS`)

```typescript
{ framework: 'HTML', htmlGenerationMode: 'html', embedImages: false, embedVectors: false }
```

These settings are passed to the reused FigmaToCode builders. `embedImages` / `embedVectors` stay `false` because **image/vector export is handled by `customHtmlMain` itself** (not via FigmaToCode's embed paths). `htmlGenerationMode: 'html'` is required — the custom generator only implements the inline-style HTML path.

### Custom HTML generation (`customHtmlMain.ts`)

独自 htmlMain。FigmaToCode の `htmlMain` をフォークし、**per-node の CSS 生成は FigmaToCode のビルダー（`HtmlDefaultBuilder` / `HtmlTextBuilder`）を再利用**しつつ、ツリー走査と画像化だけを独自実装する。狙いは sample.html のような「イラスト 1 枚が数十個の `<div data-layer="Vector">` に展開される」状態の解消。

**処理の流れ:**

1. `code.ts: generateHtmlFromNode(node)` が `nodesToJSON([node])` → `customHtmlMain(json, settings, node)` を呼ぶ。**元の Figma ノード (`node`) も渡す**のが要点（`nodesToJSON` は GROUP を inline 展開してしまうため、グラフィックのまとまり判定は GROUP 構造が残る元ツリーで行う）。
2. `pureGraphic.ts: buildFlattenRootMap(node)` が「純粋グラフィック部分木 (flatten-root)」の最上位を検出。条件 = TEXT / IMAGE フィル / 非グラフィック型を含まず、`VECTOR`/`BOOLEAN_OPERATION` を 1 つ以上含む（単なる矩形群は除外）。ルート選択ノード自身は対象外（全体を 1 枚にしない）。戻り値は `id → flatten-root` のマップ。
3. ツリー走査 (`htmlWidgetGenerator`):
   - **flatten-root に属する兄弟ノード群**は `rootId` でまとめ、メンバーの union bounding box で配置した 1 個の `<img>` に集約。
   - **IMAGE フィルの葉ノード**（写真・スクショ等）も実ファイルにエクスポートして `<img src>` で参照（子を持つ IMAGE フィルは焼き込み回避のためプレースホルダ）。
   - それ以外は FigmaToCode ビルダーで通常描画。
4. `exportNodeImage(nodeId, name)` が `figma.getNodeByIdAsync(id).exportAsync({format:'PNG'})` で PNG を取得し base64 で収集。`nodeId` でデデュープ、`MAX_IMAGES` / `MAX_TOTAL_BYTES` の上限で打ち切り（超過時はプレースホルダ）。
5. 戻り値 `{ html, css, images }` の `images` を `code.ts` が `PLAN_GENERATED.images` へ流し、HTML の `<img src>` ファイル名と一致させる。

**ビルダー再利用とモジュール初期化順序の罠:** `plugin/vendor/ftcBuilders.ts` は FigmaToCode のビルダーを再エクスポートするバレル。`htmlDefaultBuilder ⇄ htmlMain ⇄ htmlTextBuilder` が循環依存しており、`class HtmlTextBuilder extends HtmlDefaultBuilder` のため **`HtmlTextBuilder` を `HtmlDefaultBuilder` より先に再エクスポート**しないと `TypeError: parent class must be constructor` になる（順序がすべて。`package.json` の `"sideEffects": false` で副作用 import は drop されるため当てにできない）。

**`inspect` capability による制約:** 読み取り専用のため `node.visible = false` ができない。よって「グラフィック背景だけを残してテキストを一時非表示にしてエクスポート」が不可。グラフィックとテキストが混在するコンテナ（例: 数値バッジ）は背景を 1 枚に統合できず、グラフィック子が複数の `<img>` に分かれる（描画は正しいが断片化する）。

## Key Constraints

- `manifest.json` → `capabilities: ["inspect"]` — read-only Figma API; no node mutations.
- `manifest.json` → `networkAccess` only allows `ws://localhost:38756` and `http://localhost:3000`.
- `code.ts` has no `import`/`export` for Figma built-in types (they're global via `plugin-typings`), but esbuild-resolved imports from FigmaToCode are at the top.
- `third_party/FigmaToCode` is a git submodule. Its untracked content (compiled `.js` files) is suppressed via `ignore = untracked` in `.gitmodules`.
- `ui-dist/` は gitignore 対象。`bun run ui:build` または `bun run dev` で生成する。
