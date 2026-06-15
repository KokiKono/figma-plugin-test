/**
 * UI ローカル型定義 + shared 型の再エクスポート
 */

import type { GitMode } from '@figma-plugin-test/shared';

export type {
  FigmaImage,
  GitMode,
  ImplementRequest,
  ServerMessage,
  PlanGeneratedMessage,
} from '@figma-plugin-test/shared';

// ---------------------------------------------------------------------------
// UI ローカル型
// ---------------------------------------------------------------------------

/** Figma で選択中のノード情報 */
export interface NodeInfo {
  nodeId: string;
  nodeName: string;
  nodeType: string;
}

/** プラン生成完了後に保持する状態 */
export interface PlanState {
  plan: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  fileKey: string;
  images: import('@figma-plugin-test/shared').FigmaImage[];
  /** 選択ノード全体のスクリーンショット（PNG base64） */
  screenshot?: import('@figma-plugin-test/shared').FigmaImage;
  /** customHtmlMain が生成した HTML（プレビュー用） */
  html?: string;
  /** customHtmlMain が生成した CSS（プレビュー用） */
  css?: string;
}

/** WebSocket・実行状態 */
export type StatusState = '' | 'connecting' | 'running' | 'done' | 'error';

/** ログビュー切り替え */
export type ViewMode = 'claude' | 'dbg';

/** プラグイン設定 */
export interface Settings {
  /** 実行エンジン */
  executor: 'claude' | 'takt';
  /** git の作業モード（executor='claude' のとき使用）*/
  gitMode: GitMode;
  /** 選択ノード全体のスクリーンショットを Claude へ送るか否か */
  sendScreenshot: boolean;
  /** 新規ブランチの派生元ブランチ名（空文字 = 現在の HEAD をベースにする）*/
  baseBranch: string;
  /** takt workflow 名（executor='takt' のとき使用）*/
  taktWorkflow: string;
  /** takt provider（executor='takt' のとき使用）*/
  taktProvider: string;
}

export const DEFAULT_SETTINGS: Settings = {
  executor: 'claude',
  gitMode: 'checkout',
  sendScreenshot: true,
  baseBranch: '',
  taktWorkflow: 'default',
  taktProvider: 'claude-sdk',
};
