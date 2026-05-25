// ---------------------------------------------------------------------------
// 型定義（shared/src/index.ts と同期を保つこと）
// module: "none" のためファイルをスクリプトとして保つために import type は使わない
// ---------------------------------------------------------------------------
type PlanGeneratedMessage = {
  type: 'PLAN_GENERATED';
  plan: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
};

type UiToPluginMessage =
  | { type: 'IMPLEMENT_DONE' }
  | { type: 'IMPLEMENT_ERROR'; error: string };

// ---------------------------------------------------------------------------
// inspect capability では width/height/title を指定すると "Cannot show UI"
// になるため、オプションなしで showUI を呼ぶ
// ---------------------------------------------------------------------------
figma.showUI(__html__);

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
// 選択変更イベント: ノード選択のたびにプランを生成して UI へ送信
// (inspect capability では figma.codegen API は使えないため selectionchange を使用)
// ---------------------------------------------------------------------------
function sendPlanForSelection(): void {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) return;

  const node = selection[0];
  const plan = buildPlan(node);

  const msg: PlanGeneratedMessage = {
    type: 'PLAN_GENERATED',
    plan,
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
  };
  figma.ui.postMessage(msg);
}

// 起動時に現在の選択状態を送信（パネルを開いたとき用）
sendPlanForSelection();

// 以降の選択変更を監視
figma.on('selectionchange', sendPlanForSelection);

// ---------------------------------------------------------------------------
// UI からのメッセージを受信 → Figma 通知に変換
// ---------------------------------------------------------------------------
figma.ui.onmessage = (raw: unknown) => {
  const msg = raw as UiToPluginMessage;

  if (msg.type === 'IMPLEMENT_DONE') {
    figma.notify('✅ Implementation complete!');
  } else if (msg.type === 'IMPLEMENT_ERROR') {
    figma.notify(`❌ Error: ${msg.error}`, { error: true });
  }
};
