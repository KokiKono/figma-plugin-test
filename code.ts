// ---------------------------------------------------------------------------
// FigmaToCode — HTML/CSS 生成ライブラリ
//
//   Import paths use virtual package names ("figmatocode/*") to decouple
//   TypeScript type-checking from the actual source in third_party/:
//
//     TypeScript  →  src/ftc/*.d.ts  (clean typed declarations, no errors)
//     esbuild     →  third_party/FigmaToCode/**  (via alias in esbuild.plugin.mjs)
//
//   "types" is the FigmaToCode internal workspace package; esbuild resolves it
//   via the `alias` option in esbuild.plugin.mjs.
// ---------------------------------------------------------------------------
import { nodesToJSON } from 'figmatocode/nodesToJSON';
import { htmlMain } from 'figmatocode/htmlMain';
import type { PluginSettings } from 'types';

// ---------------------------------------------------------------------------
// 型定義（shared/src/index.ts と同期を保つこと）
// ---------------------------------------------------------------------------

/** code.ts → UI */
type NodeSelectedMessage = {
  type: 'NODE_SELECTED';
  nodeId: string;
  nodeName: string;
  nodeType: string;
  fileKey: string;
};

/** code.ts → UI */
type FigmaImageData = {
  nodeId: string;
  nodeName: string;
  fileName: string;
  /** Base64 エンコードされた PNG バイナリデータ */
  data: string;
};

/** code.ts → UI */
type PlanGeneratedMessage = {
  type: 'PLAN_GENERATED';
  plan: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  fileKey: string;
  suggestedBranch: string;
  images?: FigmaImageData[];
  /** 選択ノード全体のスクリーンショット（PNG base64） */
  screenshot?: FigmaImageData;
};

/** code.ts → UI */
type CwdLoadedMessage = {
  type: 'CWD_LOADED';
  cwd: string;
};

/** code.ts → UI */
type BranchLoadedMessage = {
  type: 'BRANCH_LOADED';
  branch: string;
};

/** UI → code.ts */
type UiToPluginMessage =
  | { type: 'GENERATE_PLAN' }
  | { type: 'SAVE_CWD'; cwd: string }
  | { type: 'SAVE_BRANCH'; branch: string }
  | { type: 'IMPLEMENT_DONE' }
  | { type: 'IMPLEMENT_ERROR'; error: string };

// ---------------------------------------------------------------------------
// 画像エクスポート ユーティリティ
// ---------------------------------------------------------------------------

/**
 * Uint8Array を Base64 文字列に変換する。
 * btoa は DOM lib 依存のため、RFC 4648 に準拠した手動実装を使用する。
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const len = bytes.length;
  let result = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    result += CHARS[b0 >> 2];
    result += CHARS[((b0 & 0x3) << 4) | (b1 >> 4)];
    result += i + 1 < len ? CHARS[((b1 & 0xf) << 2) | (b2 >> 6)] : '=';
    result += i + 2 < len ? CHARS[b2 & 0x3f] : '=';
  }
  return result;
}

/**
 * Figma レイヤー名をファイルシステムで安全なファイル名に変換する。
 * 例: "shutterstock_2759348675 [更新済み] 1" → "shutterstock-2759348675-updated-1.png"
 */
function nodeNameToFileName(name: string): string {
  const slug = name
    .replace(/\[更新済み\]/gi, 'updated')
    .replace(/[【】「」『』（）()]/g, '')
    .replace(/[^\w\s.-]/g, '-')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return (slug || 'image') + '.png';
}

/**
 * ノードツリーを再帰的に走査し、IMAGE フィルを持つノードを収集する。
 */
function collectImageNodes(node: SceneNode): SceneNode[] {
  const result: SceneNode[] = [];

  if ('fills' in node && Array.isArray(node.fills)) {
    if ((node.fills as ReadonlyArray<Paint>).some((f) => f.type === 'IMAGE')) {
      result.push(node);
    }
  }

  if ('children' in node) {
    for (const child of (node as ChildrenMixin).children) {
      result.push(...collectImageNodes(child as SceneNode));
    }
  }

  return result;
}

/**
 * 選択ノード以下の画像ノードをすべてエクスポートして base64 データを返す。
 * - 最大 10 ノード
 * - 合計データ量が 5 MB を超えた時点で打ち切り
 */
async function exportFigmaImages(rootNode: SceneNode): Promise<FigmaImageData[]> {
  const MAX_IMAGES = 10;
  const MAX_TOTAL_BYTES = 5 * 1024 * 1024; // 5 MB

  const imageNodes = collectImageNodes(rootNode).slice(0, MAX_IMAGES);
  const results: FigmaImageData[] = [];
  const usedNames = new Set<string>();
  let totalBytes = 0;

  for (const node of imageNodes) {
    if (totalBytes >= MAX_TOTAL_BYTES) {
      console.warn('[exportFigmaImages] 合計サイズ上限（5MB）に達したため残りをスキップ');
      break;
    }

    try {
      const bytes = await node.exportAsync({ format: 'PNG' });
      const b64 = uint8ArrayToBase64(bytes);

      if (totalBytes + b64.length > MAX_TOTAL_BYTES) {
        console.warn('[exportFigmaImages] スキップ（サイズ超過）:', node.name);
        continue;
      }

      let fileName = nodeNameToFileName(node.name);
      if (usedNames.has(fileName)) {
        const base = fileName.slice(0, -4); // remove .png
        fileName = base + '-' + node.id.replace(/[:/]/g, '') + '.png';
      }
      usedNames.add(fileName);

      results.push({ nodeId: node.id, nodeName: node.name, fileName, data: b64 });
      totalBytes += b64.length;
      console.log(`[exportFigmaImages] エクスポート: ${node.name} → ${fileName} (${bytes.length} bytes)`);
    } catch (err) {
      console.warn('[exportFigmaImages] エクスポート失敗:', node.name, err);
    }
  }

  console.log(`[exportFigmaImages] 完了: ${results.length}枚, 合計 ${Math.round(totalBytes / 1024)} KB`);
  return results;
}

/**
 * 選択ノード全体を 1x スケールで PNG エクスポートする。
 * 5MB を超える場合は null を返す（巨大フレームでの WebSocket 詰まりを防ぐ）。
 */
async function exportNodeScreenshot(node: SceneNode): Promise<FigmaImageData | null> {
  const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
  try {
    const bytes = await node.exportAsync({
      format: 'PNG',
      constraint: { type: 'SCALE', value: 1 },
    });
    if (bytes.length > MAX_BYTES) {
      console.warn('[exportNodeScreenshot] スキップ（5MB 超過）:', node.name, bytes.length, 'bytes');
      return null;
    }
    const b64 = uint8ArrayToBase64(bytes);
    const fileName = nodeNameToFileName(node.name).replace(/\.png$/, '-screenshot.png');
    console.log(`[exportNodeScreenshot] エクスポート: ${node.name} → ${fileName} (${bytes.length} bytes)`);
    return { nodeId: node.id, nodeName: node.name, fileName, data: b64 };
  } catch (err) {
    console.warn('[exportNodeScreenshot] 失敗:', node.name, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// FigmaToCode 設定（HTML モードで HTML + CSS を生成）
//   embedImages / embedVectors を false にすることで Figma への追加 API 呼び出しを省略。
// ---------------------------------------------------------------------------
const FTC_SETTINGS: PluginSettings = {
  framework: 'HTML',
  htmlGenerationMode: 'html',
  showLayerNames: true,
  embedImages: false,
  embedVectors: false,
  useColorVariables: false,
  // Tailwind（HTML モードでは未使用だが interface が要求するため設定）
  tailwindGenerationMode: 'html',
  roundTailwindValues: false,
  roundTailwindColors: false,
  baseFontSize: 16,
  useTailwind4: false,
  thresholdPercent: 0,
  baseFontFamily: '',
  fontFamilyCustomConfig: {},
  // Flutter / SwiftUI / Compose（HTML モードでは未使用）
  flutterGenerationMode: 'stateless',
  swiftUIGenerationMode: 'struct',
  composeGenerationMode: 'composable',
  // その他
  useOldPluginVersion2025: false,
  responsiveRoot: false,
};

// ---------------------------------------------------------------------------
// inspect capability では width/height/title を指定すると "Cannot show UI"
// になるため、オプションなしで showUI を呼ぶ
// ---------------------------------------------------------------------------
figma.showUI(__html__);

// ---------------------------------------------------------------------------
// 現在選択中のノードを保持
// ---------------------------------------------------------------------------
let selectedNode: SceneNode | null = null;

// ---------------------------------------------------------------------------
// FigmaToCode で HTML/CSS を生成して返す
//   nodesToJSON → Figma REST V1 JSON に変換 → htmlMain → HTML + CSS 文字列
//   失敗時は空文字列を返してフォールバック。
// ---------------------------------------------------------------------------
async function generateHtmlFromNode(node: SceneNode): Promise<{ html: string; css: string }> {
  try {
    // nodesToJSON は Figma の exportAsync(JSON_REST_V1) を呼び出す
    const converted = await nodesToJSON([node], FTC_SETTINGS);
    // htmlMain は内部的に alt-nodes として処理するため SceneNode[] にキャスト
    const result = await htmlMain(converted as unknown as SceneNode[], FTC_SETTINGS);
    return {
      html: result.html?.trim() ?? '',
      css: result.css?.trim() ?? '',
    };
  } catch (err) {
    console.error('[FigmaToCode] HTML generation failed:', err);
    return { html: '', css: '' };
  }
}

// ---------------------------------------------------------------------------
// ノード情報から実装プランのテキストを生成するヘルパー（async に変更）
// ---------------------------------------------------------------------------
async function buildPlan(node: SceneNode, fileKey: string): Promise<string> {
  const lines: string[] = [
    `# Implementation Plan`,
    ``,
    `## Figma Reference`,
    `- File Key : ${fileKey}`,
    `- Node ID  : ${node.id}`,
    `- Node Name: ${node.name}`,
    `- Node Type: ${node.type}`,
    ``,
    `## Task`,
    `Implement a React + TypeScript component that matches the Figma design above.`,
    ``,
    `### Requirements`,
    `- Follow the project's existing code style and directory conventions.`,
    `- Use TypeScript.`,
    `- Export the component as default.`,
    `- Decompose child elements into sub-components where appropriate.`,
  ];

  // ── FigmaToCode による HTML/CSS 生成 ─────────────────────────────────────
  //   Claude へ渡すプロンプトに具体的な HTML 構造と CSS スタイルを含めることで
  //   より正確なコード実装を促す。
  const { html, css } = await generateHtmlFromNode(node);
  if (html) {
    lines.push(
      ``,
      `## Generated HTML (FigmaToCode)`,
      `The following HTML was auto-generated from the Figma node.`,
      `Use it as a structural reference when implementing the component.`,
      `\`\`\`html`,
      html,
      `\`\`\``,
    );
  }
  if (css) {
    lines.push(
      ``,
      `## Generated CSS (FigmaToCode)`,
      `\`\`\`css`,
      css,
      `\`\`\``,
    );
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 選択変更: ノード情報だけ UI へ送り、プラン生成はボタン押下まで待つ
// ---------------------------------------------------------------------------
function notifySelection(): void {
  const selection = figma.currentPage.selection;
  selectedNode = selection.length > 0 ? selection[0] : null;
  console.log('[code.ts] notifySelection: ' + (selectedNode ? selectedNode.name : 'null'));

  const fileKey = figma.fileKey ?? '';

  if (!selectedNode) {
    figma.ui.postMessage({
      type: 'NODE_SELECTED', nodeId: '', nodeName: '', nodeType: '', fileKey,
    } as NodeSelectedMessage);
    return;
  }

  const msg: NodeSelectedMessage = {
    type: 'NODE_SELECTED',
    nodeId:   selectedNode.id,
    nodeName: selectedNode.name,
    nodeType: selectedNode.type,
    fileKey,
  };
  figma.ui.postMessage(msg);
}

// 起動時に即通知（Figma はキューイングして UI ロード後に届ける）＋選択変更時に再通知
notifySelection();
figma.on('selectionchange', notifySelection);

// 保存済みの cwd / branch を clientStorage から読んで UI へ送る
figma.clientStorage.getAsync('cwd').then((saved) => {
  const msg: CwdLoadedMessage = { type: 'CWD_LOADED', cwd: (saved as string) ?? '' };
  figma.ui.postMessage(msg);
});
figma.clientStorage.getAsync('branch').then((saved) => {
  const msg: BranchLoadedMessage = { type: 'BRANCH_LOADED', branch: (saved as string) ?? '' };
  figma.ui.postMessage(msg);
});

// ---------------------------------------------------------------------------
// ノード名からブランチ名候補を生成（例: "WEB670 SP" → "feature/web670-sp"）
// ---------------------------------------------------------------------------
function suggestBranch(nodeName: string): string {
  const slug = nodeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return 'feature/' + slug;
}

// ---------------------------------------------------------------------------
// UI からのメッセージを受信
// ---------------------------------------------------------------------------
figma.ui.onmessage = async (raw: unknown) => {
  const msg = raw as UiToPluginMessage;
  console.log('[code.ts] onmessage: type=' + msg.type);

  if (msg.type === 'GENERATE_PLAN') {
    if (!selectedNode) return;
    const fileKey = figma.fileKey ?? '';

    // プラン生成・画像エクスポート・スクリーンショットを順次実行
    // （Figma サンドボックスは単一スレッドのため直列処理が安全）
    const plan = await buildPlan(selectedNode, fileKey);
    const images = await exportFigmaImages(selectedNode);
    const screenshot = await exportNodeScreenshot(selectedNode);

    const reply: PlanGeneratedMessage = {
      type: 'PLAN_GENERATED',
      plan,
      nodeId:          selectedNode.id,
      nodeName:        selectedNode.name,
      nodeType:        selectedNode.type,
      fileKey,
      suggestedBranch: suggestBranch(selectedNode.name),
      images,
      screenshot:      screenshot ?? undefined,
    };
    figma.ui.postMessage(reply);
  } else if (msg.type === 'SAVE_CWD') {
    figma.clientStorage.setAsync('cwd', msg.cwd);
  } else if (msg.type === 'SAVE_BRANCH') {
    figma.clientStorage.setAsync('branch', msg.branch);
  } else if (msg.type === 'IMPLEMENT_DONE') {
    figma.notify('✅ Implementation complete!');
  } else if (msg.type === 'IMPLEMENT_ERROR') {
    figma.notify(`❌ Error: ${msg.error}`, { error: true });
  }
};
