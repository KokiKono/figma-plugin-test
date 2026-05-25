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
};

/** code.ts → UI */
type PlanGeneratedMessage = {
  type: 'PLAN_GENERATED';
  plan: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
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
// ノード情報から実装プランのテキストを生成するヘルパー
// ---------------------------------------------------------------------------
function buildPlan(node: SceneNode): string {
  const lines: string[] = [
    `# Implementation Plan`,
    ``,
    `## Target Node`,
    `- Name: ${node.name}`,
    `- Type: ${node.type}`,
    `- ID:   ${node.id}`,
    ``,
    `## Task`,
    `Please implement the React component that matches the above Figma node.`,
    ``,
    `### Requirements`,
    `- Follow the project's existing code style and directory conventions.`,
    `- Use TypeScript.`,
    `- Export the component as default.`,
    `- If the node has child elements, decompose them into sub-components as appropriate.`,
  ];

  // フレーム／コンポーネント固有の情報を追加
  if (
    node.type === 'FRAME' ||
    node.type === 'COMPONENT' ||
    node.type === 'INSTANCE'
  ) {
    const frame = node as FrameNode | ComponentNode | InstanceNode;
    lines.push(``, `### Layout`);
    lines.push(`- Width:  ${frame.width}px`);
    lines.push(`- Height: ${frame.height}px`);
    lines.push(`- Layout: ${frame.layoutMode ?? 'NONE'}`);
    if (frame.layoutMode !== 'NONE') {
      lines.push(`- Gap:    ${frame.itemSpacing}px`);
      lines.push(
        `- Padding: top=${frame.paddingTop} right=${frame.paddingRight} bottom=${frame.paddingBottom} left=${frame.paddingLeft}`,
      );
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 選択変更: ノード情報だけ UI へ送り、プラン生成はボタン押下まで待つ
// ---------------------------------------------------------------------------
function notifySelection(): void {
  const selection = figma.currentPage.selection;
  selectedNode = selection.length > 0 ? selection[0] : null;
  console.log('[code.ts] notifySelection called, selection.length=' + selection.length + ', node=' + (selectedNode ? selectedNode.name : 'null'));

  if (!selectedNode) {
    console.log('[code.ts] postMessage NODE_SELECTED (empty)');
    figma.ui.postMessage({ type: 'NODE_SELECTED', nodeId: '', nodeName: '', nodeType: '' } as NodeSelectedMessage);
    return;
  }

  const msg: NodeSelectedMessage = {
    type: 'NODE_SELECTED',
    nodeId: selectedNode.id,
    nodeName: selectedNode.name,
    nodeType: selectedNode.type,
  };
  console.log('[code.ts] postMessage NODE_SELECTED: ' + JSON.stringify(msg));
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
  console.log('[code.ts] onmessage received: type=' + msg.type);

  if (msg.type === 'GENERATE_PLAN') {
    // UI の「プランを生成」ボタンが押された
    if (!selectedNode) return;
    const plan = buildPlan(selectedNode);
    const reply: PlanGeneratedMessage = {
      type: 'PLAN_GENERATED',
      plan,
      nodeId: selectedNode.id,
      nodeName: selectedNode.name,
      nodeType: selectedNode.type,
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
