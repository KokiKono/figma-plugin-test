# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Project Does

**Figma Plugin + Local Implementation Bridge**: A Figma Dev Mode plugin that selects a node, generates an implementation plan (enriched with FigmaToCode HTML/CSS output), sends it to a local NestJS server via WebSocket, and the server spawns `claude` CLI to implement the code — streaming output back to the plugin UI in real time.

```
[Figma Dev Mode] → select node
  → code.ts: buildPlan() generates plan + FigmaToCode HTML/CSS
  → Plugin UI: user enters cwd + branch, clicks "Implement"
  → WebSocket (ws://localhost:38756)
  → NestJS ImplementGateway → ExecutorService
  → spawn('claude --print "{prompt}" --output-format stream-json')
  → stdout streamed back to Plugin UI
```

## Commands

```bash
bun run dev          # plugin (esbuild --watch) + UI (vite --watch) + server (nest --watch) concurrently
bun run build        # esbuild: code.ts → code.js + vite: ui-src/ → ui-dist/index.html
bun run ui:build     # vite build only (ui-src/ → ui-dist/index.html)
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
├── code.ts              # Figma plugin main thread (runs inside Figma sandbox)
├── manifest.json        # Figma plugin config (editorType: dev, capability: inspect)
│                        #   "ui": "ui-dist/index.html" ← Vite ビルド出力
├── esbuild.plugin.mjs   # Build script: bundles code.ts → code.js (IIFE)
├── vite.config.ts       # Vite build config for React UI (ui-src/ → ui-dist/)
├── tsconfig.json        # code.ts 用型チェック設定（JSX なし、Figma sandbox 向け）
├── tsconfig.ui.json     # ui-src/ 用型チェック設定（React/JSX, DOM lib）
├── ui-src/              # React UI ソース（Vite でビルド → ui-dist/index.html）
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
- **FigmaToCode integration**: On "Generate Plan", calls `nodesToJSON()` (Figma's `exportAsync({ format: "JSON_REST_V1" })` internally) then `htmlMain()` to produce HTML + CSS, which are appended to the plan text.
- `buildPlan()` is async because of FigmaToCode's async Figma API calls.
- Persists `cwd` and `branch` across sessions via `figma.clientStorage`.

### Build system

Two independent build pipelines:

**Plugin main thread**: esbuild bundles `code.ts` and all its imports (including FigmaToCode backend) into a single IIFE `code.js`. Plain `tsc` is not used for compilation because `module: "none"` cannot resolve imports.

**Plugin UI**: Vite (with `@vitejs/plugin-react-swc`) compiles `ui-src/` → `ui-dist/index.html`. `vite-plugin-singlefile` inlines all CSS and JS into the single HTML file so Figma can load it as a local file.

**Virtual package pattern** for FigmaToCode imports in `code.ts`:
- TypeScript sees → `src/ftc/*.d.ts` (clean typed declarations, no type errors)
- esbuild sees → actual FigmaToCode source via `alias` in `esbuild.plugin.mjs`

```javascript
// esbuild.plugin.mjs aliases
'figmatocode/nodesToJSON' → third_party/FigmaToCode/packages/backend/src/altNodes/jsonNodeConversion.ts
'figmatocode/htmlMain'    → third_party/FigmaToCode/packages/backend/src/html/htmlMain.ts
'types'                   → third_party/FigmaToCode/packages/types/src/index.ts
```

`react`/`react-dom` are marked `external` — they appear only as string literals in FigmaToCode's generated output, not as real imports.

### React UI (`ui-src/`)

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

`embedImages: false` skips async image export calls (keeps plan generation fast).

## Key Constraints

- `manifest.json` → `capabilities: ["inspect"]` — read-only Figma API; no node mutations.
- `manifest.json` → `networkAccess` only allows `ws://localhost:38756` and `http://localhost:3000`.
- `code.ts` has no `import`/`export` for Figma built-in types (they're global via `plugin-typings`), but esbuild-resolved imports from FigmaToCode are at the top.
- `third_party/FigmaToCode` is a git submodule. Its untracked content (compiled `.js` files) is suppressed via `ignore = untracked` in `.gitmodules`.
- `ui-dist/` は gitignore 対象。`bun run ui:build` または `bun run dev` で生成する。
