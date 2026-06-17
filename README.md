# figma-plugin-test

Figma の Dev Mode（コードタブ）で選択したノードの実装プランを生成し、  
ローカルの常駐サーバー経由で `claude` CLI を実行してコードファイルへ反映する  
**Figma Plugin + ローカル実装ブリッジ** のプロトタイプです。

---

## 概要・目的

デザイナーとエンジニアの間に生じる「Figma → コード化」の手作業を自動化します。

1. Figma Dev Mode でコンポーネント・フレームなどのノードを選択
2. Plugin UI にノード情報が表示され、「Generate Plan」で実装プラン（HTML/CSS 付き）を生成
3. 作業ディレクトリ（cwd）とブランチを入力し「実装する」ボタンを押す
4. ローカルの NestJS サーバーへ WebSocket 経由でプランを送信
5. サーバーが `claude` CLI を実行し、実装結果をリアルタイムで UI にストリーミング

```
[Figma Dev Mode]
  ├─ figma.showUI(__html__) で Plugin UI を表示
  └─ figma.on('selectionchange') → 選択ノード情報を UI へ送信

[Plugin UI (React / ui/)]
  ├─ 「Generate Plan」→ code.ts: buildPlan() でプラン + custom HTML/CSS を生成
  ├─ cwd / ブランチを入力
  └─ 「実装する」ボタン
       └─ WebSocket → ws://localhost:38756

[Local NestJS Server (server/)]
  └─ ImplementGateway
       └─ ExecutorService.execute()
            └─ spawn('claude', ['--print', plan, ...])
                 └─ stdout チャンク → WebSocket → UI にリアルタイム表示
```

---

## プロジェクト構成

```
figma-plugin-test/
├── plugin/              # Figma プラグインメインスレッド（esbuild → dist/code.js）
│   ├── code.ts          #   プラグイン本体（選択監視 + プラン生成 + UI 連携）
│   ├── customHtmlMain.ts  # 独自 htmlMain（イラスト/画像を img に集約）
│   ├── pureGraphic.ts   #   純粋グラフィック部分木の検出
│   ├── imageUtils.ts    #   画像ユーティリティ共通
│   ├── ftc/             #   FigmaToCode 型スタブ（tsc 用 .d.ts）
│   └── vendor/
│       └── ftcBuilders.ts  # FigmaToCode ビルダー群バレル（esbuild 専用）
├── ui/                  # プラグイン UI（React, Vite → ui-dist/index.html）
│   ├── App.tsx          #   状態オーケストレーション
│   ├── hooks/           #   usePluginMessages / useWebSocket / useTimer
│   └── components/      #   Header / CwdInput / BranchInput / PlanSection 等
├── dist/                # プラグイン本体ビルド成果物（自動生成 / gitignore）
├── manifest.json        # Figma プラグイン設定
├── tsconfig.json        # プラグイン用 TypeScript 設定
├── package.json         # ルート（Bun workspaces: shared / server）
│
├── shared/              # 共有型定義パッケージ
│   └── src/
│       └── index.ts     # Plugin ↔ Server 間メッセージ型
│
└── server/              # ローカル常駐プロセス（NestJS）
    └── src/
        ├── main.ts                        # サーバー起動
        ├── app.module.ts
        ├── health.controller.ts           # GET /health
        ├── implement/
        │   ├── implement.gateway.ts       # WebSocket Gateway (port 38756)
        │   └── implement.service.ts       # claude プロンプト組み立て
        └── executor/
            ├── executor.service.ts        # claude CLI spawn + stdout stream
            └── which.ts                   # claude バイナリパス解決
```

---

## 必要な環境

| ツール | バージョン |
|---|---|
| Node.js | 24.x（`.node-version` 参照） |
| Bun | 最新（パッケージ管理・スクリプト実行に使用） |
| TypeScript | 6.x（devDependencies に含む） |
| `claude` CLI | 最新（`npm install -g @anthropic-ai/claude-code` でインストール） |
| Figma Desktop App | 最新 |

---

## セットアップ

```bash
# 1. リポジトリをクローン
git clone https://github.com/KokiKono/figma-plugin-test.git
cd figma-plugin-test

# 2. 全ワークスペースの依存をインストール（plugin / shared / server）
bun install

# 3. プラグイン本体（dist/code.js）と UI（ui-dist/index.html）をビルド
bun run build
```

---

## 起動方法

### 1. 開発サーバーを起動（推奨）

```bash
bun run dev
```

プラグイン本体（esbuild `--watch`）・UI（Vite `build --watch`）・サーバー（`nest start --watch`）の **3プロセスを同時にホットリロード**で起動します。  
ファイルを保存するたびに自動で再ビルド・再起動されます。

```
[plugin] plugin/code.ts の変更を検知 → dist/code.js を自動再生成（esbuild）
[ui]     ui/ の変更を検知 → ui-dist/index.html を自動再生成（Vite）
[server] server/src/ の変更を検知 → NestJS を自動再起動
```

起動後、以下のエンドポイントが有効になります：

| エンドポイント | 用途 |
|---|---|
| `ws://localhost:38756` | Figma Plugin UI との WebSocket 通信 |
| `http://localhost:3000/health` | サーバー死活確認 |

### 2. Figma プラグインを読み込む

1. **Figma Desktop App** を開く
2. 任意のファイルで **Dev Mode**（開発モード）に切り替える
3. メニュー → **Plugins > Development > Import plugin from manifest...** を選択
4. このリポジトリの `manifest.json` を選択してロード
5. Plugins パネルからプラグインを実行する

### 3. 使い方

1. Figma Dev Mode でコンポーネント・フレームなどのノードを選択（選択は Plugin UI に自動反映される）
2. Plugin UI で **「Generate Plan」** をクリック → 実装プラン（FigmaToCode の HTML/CSS 付き）が生成される
3. **作業ディレクトリ（cwd）** と **ブランチ名** を入力する
4. **「実装する」** ボタンをクリック
5. サーバーが `claude` CLI を実行し、出力がリアルタイムで表示される
6. 完了後、Figma 右下に `✅ Implementation complete!` 通知が出る

---

## 開発コマンド

```bash
# plugin + ui + server を同時にホットリロード（通常の開発はこれだけでOK）
bun run dev

# プラグイン本体のみウォッチビルド（esbuild）
bun run watch

# UI のみウォッチビルド（Vite）
bun run ui:dev

# サーバーのみウォッチ起動
bun run server:dev

# プラグイン本体 + UI を1回ビルド
bun run build

# 型チェック（plugin + ui の両 tsconfig）
bun run typecheck

# サーバーをプロダクションビルド
bun run server:build

# ESLint
bun run lint
bun run lint:fix
```

---

## 環境変数

サーバー起動時に以下の環境変数で動作を変更できます。

| 変数名 | デフォルト | 説明 |
|---|---|---|
| `PORT` | `3000` | HTTP サーバーのポート番号 |
| `CLAUDE_PATH` | （自動解決） | `claude` CLI のフルパス |

```bash
# 例: claude のパスを明示指定する場合
CLAUDE_PATH=/usr/local/bin/claude bun run server:dev
```

---

## 通信プロトコル

型定義は `shared/src/index.ts` に集約されています。

### Plugin UI → Server

```typescript
// 「実装する」ボタン押下時に WebSocket で送信（ImplementRequest）
{
  type: 'implement',
  plan: string,         // 実装プランのテキスト（HTML/CSS 含む）
  nodeId: string,       // Figma ノード ID
  nodeName: string,     // ノード名
  nodeType: string,     // FRAME / COMPONENT / INSTANCE / ...
  cwd: string,          // claude を実行するローカルディレクトリ（絶対パス）
  branch?: string,      // 作業ブランチ名（省略時はブランチ操作なし）
  fileKey?: string,     // Figma ファイルキー（MCP 参照用）
  images?: FigmaImage[],     // エクスポートした画像データ
  screenshot?: FigmaImage,   // 選択ノード全体のスクリーンショット
  gitMode?: 'checkout' | 'worktree',  // git 作業モード（省略時 checkout）
  baseBranch?: string,       // 新規ブランチの派生元
  executor?: 'claude' | 'takt',  // 実行エンジン（省略時 claude）
}

// その他: { type: 'stop' }（中断） / { type: 'user_input', text } （stdin 送信）
```

### Server → Plugin UI

```typescript
{ type: 'connected' }                      // 接続確立
{ type: 'output',     chunk: string }      // claude stdout チャンク（生）
{ type: 'claude_log', chunk: string }      // 整形済み実行ログ（ANSI 除去）
{ type: 'input_request', prompt: string }  // Claude がユーザー入力待ち
{ type: 'done',       exitCode: number }   // 実行完了（elapsedMs?）
{ type: 'stopped' }                        // 中断完了
{ type: 'error',      message: string }    // エラー
```

## ライセンス

本プロジェクトは [GNU General Public License v3.0 or later](LICENSE)（GPL-3.0-or-later）で配布されます。

`third_party/FigmaToCode`（GPL-3.0）をフォーク・vendor してプラグイン本体（`dist/code.js`）にバンドルしているため、その派生物である本プロジェクト全体が GPLv3 のコピーレフト条件に従います。
