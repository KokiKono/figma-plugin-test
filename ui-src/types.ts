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
}

/** WebSocket・実行状態 */
export type StatusState = '' | 'connecting' | 'running' | 'done' | 'error';

/** ログビュー切り替え */
export type ViewMode = 'claude' | 'dbg';

/** プラグイン設定 */
export interface Settings {
  /** git の作業モード */
  gitMode: GitMode;
}

export const DEFAULT_SETTINGS: Settings = {
  gitMode: 'checkout',
};
