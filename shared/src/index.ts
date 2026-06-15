/**
 * Shared type definitions between Figma plugin (code.ts / ui.html) and local NestJS server.
 */

// ---------------------------------------------------------------------------
// 共通型
// ---------------------------------------------------------------------------

/** git の作業モード */
export type GitMode = 'checkout' | 'worktree';

/** Figma からエクスポートした画像ファイル */
export interface FigmaImage {
  /** Figma ノード ID */
  nodeId: string;
  /** Figma レイヤー名（HTML の data-layer 属性値と一致） */
  nodeName: string;
  /** 保存先ファイル名（例: "hero-image.png"） */
  fileName: string;
  /** Base64 エンコードされた PNG バイナリデータ */
  data: string;
}

// ---------------------------------------------------------------------------
// Plugin UI → Server (WebSocket)
// ---------------------------------------------------------------------------

/** UI が「実装する」ボタンを押したときにサーバーへ送るメッセージ */
export interface ImplementRequest {
  type: 'implement';
  /** codegen で生成した実装プラン（テキスト） */
  plan: string;
  /** 対象 Figma ノードの ID */
  nodeId: string;
  /** 対象 Figma ノードの名前 */
  nodeName: string;
  /** 対象 Figma ノードの種別 (FRAME, COMPONENT, etc.) */
  nodeType: string;
  /** claude CLI を実行するローカルディレクトリ（絶対パス） */
  cwd: string;
  /** 作業ブランチ名（省略時はブランチ操作なし） */
  branch?: string;
  /** Figma ファイルキー（MCP 参照用）*/
  fileKey?: string;
  /** Figma からエクスポートした画像データ（省略時はなし） */
  images?: FigmaImage[];
  /** 選択ノード全体のスクリーンショット（PNG base64、省略時はなし） */
  screenshot?: FigmaImage;
  /** git の作業モード（省略時は 'checkout'）*/
  gitMode?: GitMode;
  /** 新規ブランチの派生元ブランチ（省略時は現在の HEAD）*/
  baseBranch?: string;
  /** 実行エンジン（省略時は 'claude'）*/
  executor?: 'claude' | 'takt';
  /** takt workflow 名（executor='takt' のとき使用、省略時は 'default'）*/
  taktWorkflow?: string;
  /** takt provider（executor='takt' のとき使用、省略時は 'claude-sdk'）*/
  taktProvider?: string;
}

/** UI が「中断」ボタンを押したときにサーバーへ送るメッセージ */
export interface StopRequest {
  type: 'stop';
}

/** UI から Claude の stdin へテキストを送るメッセージ */
export interface UserInputRequest {
  type: 'user_input';
  text: string;
}

// ---------------------------------------------------------------------------
// Server → Plugin UI (WebSocket)
// ---------------------------------------------------------------------------

/** claude の標準出力チャンク */
export interface OutputMessage {
  type: 'output';
  chunk: string;
}

/** 実行完了通知 */
export interface DoneMessage {
  type: 'done';
  exitCode: number;
  /** claude プロセスの実行時間（ミリ秒） */
  elapsedMs?: number;
}

/** 中断完了通知 */
export interface StoppedMessage {
  type: 'stopped';
}

/** エラー通知 */
export interface ErrorMessage {
  type: 'error';
  message: string;
}

/** WebSocket 接続確立通知 */
export interface ConnectedMessage {
  type: 'connected';
}

/** Claude がユーザー入力を待っているときの通知（stdout に質問が現れたとき） */
export interface InputRequestMessage {
  type: 'input_request';
  /** Claude が表示した質問テキスト */
  prompt: string;
}

/** processChunk で整形した Claude 実行ログ（ANSI 除去済み） */
export interface ClaudeLogMessage {
  type: 'claude_log';
  chunk: string;
}

/** サーバーからプラグイン UI へ送るメッセージのユニオン型 */
export type ServerMessage =
  | ConnectedMessage
  | OutputMessage
  | ClaudeLogMessage
  | DoneMessage
  | StoppedMessage
  | ErrorMessage
  | InputRequestMessage;

// ---------------------------------------------------------------------------
// code.ts → ui.html (figma.ui.postMessage)
// ---------------------------------------------------------------------------

/** codegen generate イベント後、プラグインコアから UI へ送るメッセージ */
export interface PlanGeneratedMessage {
  type: 'PLAN_GENERATED';
  plan: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  /** ノード名から自動生成したブランチ名候補 */
  suggestedBranch: string;
  /** Figma からエクスポートした画像データ */
  images?: FigmaImage[];
  /** 選択ノード全体のスクリーンショット（PNG base64） */
  screenshot?: FigmaImage;
  /** customHtmlMain が生成した HTML（プレビュー用、code フェンス除去済み） */
  html?: string;
  /** customHtmlMain が生成した CSS（プレビュー用） */
  css?: string;
}

// ---------------------------------------------------------------------------
// Plugin UI → Server (HTTP)
// ---------------------------------------------------------------------------

/**
 * 「HTML化の確認」ボタンで送る、customHtmlMain 結果のプレビュー保存リクエスト。
 * サーバーが自己完結 HTML を /tmp に保存し、デフォルトブラウザで開く。
 */
export interface PreviewRequest {
  /** 対象 Figma ノードの ID（保存ファイル名に使用） */
  nodeId: string;
  /** 対象 Figma ノードの名前（<title> に使用） */
  nodeName: string;
  /** customHtmlMain が生成した HTML */
  html: string;
  /** customHtmlMain が生成した CSS */
  css: string;
  /** HTML 内の <img src> と対応する画像データ（data URI 化して埋め込む） */
  images?: FigmaImage[];
}

/** プレビュー保存リクエストのレスポンス */
export interface PreviewResponse {
  /** 保存に成功したか */
  ok: boolean;
  /** 保存した HTML ファイルの絶対パス */
  path?: string;
  /** 失敗時のメッセージ */
  error?: string;
}

// ---------------------------------------------------------------------------
// ui.html → code.ts (parent.postMessage)
// ---------------------------------------------------------------------------

/** 実装成功時に UI からプラグインコアへ通知 */
export interface ImplementDoneMessage {
  type: 'IMPLEMENT_DONE';
}

/** 実装失敗時に UI からプラグインコアへ通知 */
export interface ImplementErrorMessage {
  type: 'IMPLEMENT_ERROR';
  error: string;
}

/** UI からプラグインコアへ送るメッセージのユニオン型 */
export type UiToPluginMessage = ImplementDoneMessage | ImplementErrorMessage;
