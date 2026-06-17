# figma-plugin-test

Figma の Dev Mode（コードタブ）で選択したノードの実装プランを生成し、  
ローカルの常駐サーバー経由で `claude` CLI を実行してコードファイルへ反映する  
**Figma Plugin + ローカル実装ブリッジ** のプロトタイプです。

---

## 概要・目的

デザイナーとエンジニアの間に生じる「Figma → コード化」の手作業を自動化します。

1. Figma Dev Mode でコンポーネントを選択
2. Plugin UI にノード情報と実装プランが自動生成される
3. 「この plan でローカル実装」ボタンを押す
4. ローカルの NestJS サーバーへ WebSocket 経由でプランを送信
5. サーバーが `claude` CLI を実行し、実装結果をリアルタイムでUIにストリーミング

```
[Figma Dev Mode]
  └─ figma.codegen.on('generate')
       └─ buildPlan() でプラン生成
       └─ figma.ui.postMessage → Plugin UI へ送信

[Plugin UI (ui.html)]
  ├─ プラン・ノード情報を表示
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
│   ├── code.ts          #   プラグイン本体（codegen + UI 連携）
│   ├── customHtmlMain.ts  # 独自 htmlMain（イラスト/画像を img に集約）
│   ├── pureGraphic.ts   #   純粋グラフィック部分木の検出
│   ├── imageUtils.ts    #   画像ユーティリティ共通
│   ├── ftc/             #   FigmaToCode 型スタブ（tsc 用 .d.ts）
│   └── vendor/
│       └── ftcBuilders.ts  # FigmaToCode ビルダー群バレル（esbuild 専用）
├── ui/                  # プラグイン UI（React, Vite → ui-dist/index.html）
├── dist/                # プラグイン本体ビルド成果物（自動生成 / gitignore）
├── manifest.json        # Figma プラグイン設定
├── tsconfig.json        # プラグイン用 TypeScript 設定
├── package.json         # ルート（npm workspaces）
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
| npm | 10.x 以上 |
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
npm install

# 3. プラグインをビルド（code.ts → code.js）
npm run build
```

---

## 起動方法

### 1. 開発サーバーを起動（推奨）

```bash
npm run dev
```

プラグイン（`tsc --watch`）とサーバー（`nest start --watch`）を**同時にホットリロード**で起動します。  
ファイルを保存するたびに自動で再ビルド・再起動されます。

```
[plugin] code.ts の変更を検知 → code.js を自動再生成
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

1. Figma Dev Mode でコンポーネント・フレームなどのノードを選択
2. Inspect パネルの **Code タブ** にプランが表示される
3. Plugin UI（ポップアップパネル）にもプランが自動表示される
4. **「🚀 この plan でローカル実装」** ボタンをクリック
5. サーバーが `claude` CLI を実行し、出力がリアルタイムで表示される
6. 完了後、Figma 右下に `✅ Implementation complete!` 通知が出る

---

## 開発コマンド

```bash
# plugin + server を同時にホットリロード（通常の開発はこれだけでOK）
npm run dev

# プラグインのみウォッチビルド
npm run watch

# サーバーのみウォッチ起動
npm run server:dev

# プラグインを1回ビルド
npm run build

# サーバーをプロダクションビルド
npm run server:build

# ESLint
npm run lint
npm run lint:fix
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
CLAUDE_PATH=/usr/local/bin/claude npm run server:dev
```

---

## 通信プロトコル

型定義は `shared/src/index.ts` に集約されています。

### Plugin UI → Server

```typescript
// 「実装する」ボタン押下時に WebSocket で送信
{
  type: 'implement',
  plan: string,      // 実装プランのテキスト
  nodeId: string,    // Figma ノード ID
  nodeName: string,  // ノード名
  nodeType: string,  // FRAME / COMPONENT / INSTANCE / ...
}
```

### Server → Plugin UI

```typescript
{ type: 'connected' }                      // 接続確立
{ type: 'output',  chunk: string }         // claude stdout チャンク
{ type: 'done',    exitCode: number }      // 実行完了
{ type: 'error',   message: string }       // エラー
```

## ライセンス

本プロジェクトは [GNU General Public License v3.0 or later](LICENSE)（GPL-3.0-or-later）で配布されます。

`third_party/FigmaToCode`（GPL-3.0）をフォーク・vendor してプラグイン本体（`dist/code.js`）にバンドルしているため、その派生物である本プロジェクト全体が GPLv3 のコピーレフト条件に従います。
