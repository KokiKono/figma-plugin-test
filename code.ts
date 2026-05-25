// ---------------------------------------------------------------------------
// 型定義（shared/src/index.ts と同期を保つこと）
// module: "none" のためファイルをスクリプトとして保つために import type は使わない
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
// inspect capability では width/height/title を指定すると "Cannot show UI"
// になるため、オプションなしで showUI を呼ぶ
// ---------------------------------------------------------------------------
figma.showUI(__html__);

// ---------------------------------------------------------------------------
// 現在選択中のノードを保持
// ---------------------------------------------------------------------------
let selectedNode: SceneNode | null = null;

// ---------------------------------------------------------------------------
// ヘルパー：RGBA → CSS 色文字列
// ---------------------------------------------------------------------------
function paintToCSS(paint: Paint): string {
  if (paint.type === 'SOLID') {
    const { r, g, b } = paint.color;
    const a = paint.opacity ?? 1;
    const ri = Math.round(r * 255);
    const gi = Math.round(g * 255);
    const bi = Math.round(b * 255);
    return a >= 1 ? `rgb(${ri},${gi},${bi})` : `rgba(${ri},${gi},${bi},${a.toFixed(2)})`;
  }
  if (paint.type === 'IMAGE') return '[image]';
  if (paint.type === 'GRADIENT_LINEAR') return '[gradient-linear]';
  if (paint.type === 'GRADIENT_RADIAL') return '[gradient-radial]';
  return paint.type;
}

// ---------------------------------------------------------------------------
// ヘルパー：ノードの fills / strokes を文字列化
// ---------------------------------------------------------------------------
function extractPaints(node: SceneNode, prop: 'fills' | 'strokes'): string[] {
  if (!(prop in node)) return [];
  const paints = (node as GeometryMixin)[prop];
  if (!Array.isArray(paints)) return [];
  return (paints as readonly Paint[])
    .filter((p) => p.visible !== false)
    .map(paintToCSS);
}

// ---------------------------------------------------------------------------
// ヘルパー：子ノードの概要を最大 depth レベル分ツリー形式で返す
// ---------------------------------------------------------------------------
function summarizeChildren(node: SceneNode, depth: number, indent: string): string[] {
  if (!('children' in node) || depth === 0) return [];
  const lines: string[] = [];
  for (const child of (node as ChildrenMixin).children.slice(0, 20)) {
    let info = `${indent}- [${child.type}] "${child.name}"`;
    if (child.type === 'TEXT') {
      const chars = (child as TextNode).characters;
      info += `: "${chars.slice(0, 60)}${chars.length > 60 ? '…' : ''}"`;
    }
    if ('width' in child) {
      info += ` (${Math.round((child as LayoutMixin).width)}×${Math.round((child as LayoutMixin).height)})`;
    }
    lines.push(info);
    lines.push(...summarizeChildren(child as SceneNode, depth - 1, indent + '  '));
  }
  return lines;
}

// ---------------------------------------------------------------------------
// ノード情報から実装プランのテキストを生成するヘルパー
// ---------------------------------------------------------------------------
function buildPlan(node: SceneNode, fileKey: string): string {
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

  // ── レイアウト情報（Frame / Component / Instance）───────────────────────
  if (
    node.type === 'FRAME' ||
    node.type === 'COMPONENT' ||
    node.type === 'INSTANCE'
  ) {
    const frame = node as FrameNode | ComponentNode | InstanceNode;
    lines.push(``, `## Layout`);
    lines.push(`- Width:  ${Math.round(frame.width)}px`);
    lines.push(`- Height: ${Math.round(frame.height)}px`);
    lines.push(`- LayoutMode: ${frame.layoutMode ?? 'NONE'}`);
    if (frame.layoutMode !== 'NONE') {
      lines.push(`- Gap:    ${frame.itemSpacing}px`);
      lines.push(`- Padding: top=${frame.paddingTop} right=${frame.paddingRight} bottom=${frame.paddingBottom} left=${frame.paddingLeft}`);
      lines.push(`- PrimaryAxis: ${frame.primaryAxisAlignItems}`);
      lines.push(`- CounterAxis: ${frame.counterAxisAlignItems}`);
    }
    if ('cornerRadius' in frame) {
      const r = (frame as FrameNode).cornerRadius;
      if (typeof r === 'number' && r > 0) lines.push(`- BorderRadius: ${r}px`);
    }
  }

  // ── テキストノード ────────────────────────────────────────────────────────
  if (node.type === 'TEXT') {
    const text = node as TextNode;
    lines.push(``, `## Text`);
    lines.push(`- Content : "${text.characters}"`);
    if (typeof text.fontSize === 'number') lines.push(`- FontSize: ${text.fontSize}px`);
    if (typeof text.fontName !== 'symbol') {
      const fn = text.fontName as FontName;
      lines.push(`- Font    : ${fn.family} ${fn.style}`);
    }
    if (typeof text.textAlignHorizontal === 'string') lines.push(`- Align   : ${text.textAlignHorizontal}`);
    if (typeof text.lineHeight !== 'symbol' && typeof text.lineHeight === 'object') {
      const lh = text.lineHeight as LineHeight;
      if ('value' in lh) lines.push(`- LineHeight: ${lh.value}${lh.unit === 'PERCENT' ? '%' : 'px'}`);
    }
  }

  // ── ビジュアルスタイル ────────────────────────────────────────────────────
  const fills = extractPaints(node, 'fills');
  const strokes = extractPaints(node, 'strokes');
  if (fills.length > 0 || strokes.length > 0) {
    lines.push(``, `## Visual Style`);
    if (fills.length > 0) lines.push(`- Fill   : ${fills.join(', ')}`);
    if (strokes.length > 0) lines.push(`- Stroke : ${strokes.join(', ')}`);
  }
  if ('opacity' in node && (node as BlendMixin).opacity < 1) {
    lines.push(`- Opacity: ${((node as BlendMixin).opacity * 100).toFixed(0)}%`);
  }

  // ── 子要素ツリー（2階層まで）─────────────────────────────────────────────
  if ('children' in node && (node as ChildrenMixin).children.length > 0) {
    lines.push(``, `## Children (${(node as ChildrenMixin).children.length} direct)`);
    lines.push(...summarizeChildren(node, 2, ''));
  }

  // ── Figma MCP 指示 ────────────────────────────────────────────────────────
  lines.push(
    ``,
    `## How to get full design context`,
    `Use the Figma MCP tools to get accurate styles and visuals before writing code:`,
    `1. mcp__Figma__get_design_context  fileKey="${fileKey}"  nodeId="${node.id}"`,
    `2. mcp__Figma__get_screenshot      fileKey="${fileKey}"  nodeId="${node.id}"`,
    `These return the exact CSS properties, color tokens, spacing, and a screenshot.`,
  );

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
figma.ui.onmessage = (raw: unknown) => {
  const msg = raw as UiToPluginMessage;
  console.log('[code.ts] onmessage: type=' + msg.type);

  if (msg.type === 'GENERATE_PLAN') {
    if (!selectedNode) return;
    const fileKey = figma.fileKey ?? '';
    const plan = buildPlan(selectedNode, fileKey);
    const reply: PlanGeneratedMessage = {
      type: 'PLAN_GENERATED',
      plan,
      nodeId:          selectedNode.id,
      nodeName:        selectedNode.name,
      nodeType:        selectedNode.type,
      fileKey,
      suggestedBranch: suggestBranch(selectedNode.name),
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
