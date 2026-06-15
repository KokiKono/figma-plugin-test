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
import type { PluginSettings } from 'types';
import { customHtmlMain } from './customHtmlMain';
import {
  FigmaImageData,
  uint8ArrayToBase64,
  nodeNameToFileName,
} from './imageUtils';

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
  /** customHtmlMain が生成した HTML（プレビュー用） */
  html?: string;
  /** customHtmlMain が生成した CSS（プレビュー用） */
  css?: string;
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
// HTML/CSS を生成して返す（独自 htmlMain）
//   nodesToJSON → Figma REST V1 JSON に変換 → customHtmlMain → HTML + CSS + images
//   純粋グラフィック部分木（イラスト／アイコン）は PNG に集約され <img> 化される。
//   失敗時は空文字列を返してフォールバック。
// ---------------------------------------------------------------------------
async function generateHtmlFromNode(
  node: SceneNode,
): Promise<{ html: string; css: string; images: FigmaImageData[] }> {
  try {
    // nodesToJSON は Figma の exportAsync(JSON_REST_V1) を呼び出す
    const converted = await nodesToJSON([node], FTC_SETTINGS);
    // customHtmlMain は内部的に alt-nodes として処理するため SceneNode[] にキャスト
    const result = await customHtmlMain(converted as unknown as SceneNode[], FTC_SETTINGS, node);
    return {
      html: result.html?.trim() ?? '',
      css: result.css?.trim() ?? '',
      images: result.images ?? [],
    };
  } catch (err) {
    console.error('[customHtmlMain] HTML generation failed:', err);
    return { html: '', css: '', images: [] };
  }
}

// ---------------------------------------------------------------------------
// ノード情報から実装プランのテキストを生成するヘルパー（async に変更）
// ---------------------------------------------------------------------------
async function buildPlan(
  node: SceneNode,
  fileKey: string,
): Promise<{ plan: string; images: FigmaImageData[]; html: string; css: string }> {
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

  // ── 独自 htmlMain による HTML/CSS 生成 ───────────────────────────────────
  //   Claude へ渡すプロンプトに具体的な HTML 構造と CSS スタイルを含めることで
  //   より正確なコード実装を促す。イラスト／アイコンは <img> に集約され、
  //   その PNG は images として返り、images[] ペイロード経由でサーバへ送られる。
  const { html, css, images } = await generateHtmlFromNode(node);
  if (html) {
    lines.push(
      ``,
      `## Generated HTML`,
      `The following HTML was auto-generated from the Figma node.`,
      `Use it as a structural reference when implementing the component.`,
      `Illustration/icon vector clusters are collapsed into <img> elements; their`,
      `src filenames correspond to the exported image assets.`,
      `\`\`\`html`,
      html,
      `\`\`\``,
    );
  }
  if (css) {
    lines.push(
      ``,
      `## Generated CSS`,
      `\`\`\`css`,
      css,
      `\`\`\``,
    );
  }

  return { plan: lines.join('\n'), images, html, css };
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

    // プラン生成・スクリーンショットを順次実行
    // （Figma サンドボックスは単一スレッドのため直列処理が安全）
    //   画像（イラスト／アイコン／IMAGE フィル）の集約・エクスポートは
    //   customHtmlMain が一元的に行い、HTML 内の src と一致する images を返す。
    const { plan, images, html, css } = await buildPlan(selectedNode, fileKey);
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
      html,
      css,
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
