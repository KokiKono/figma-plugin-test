// ---------------------------------------------------------------------------
// customHtmlMain — FigmaToCode htmlMain の独自実装（HTML モード専用）
//
//   FigmaToCode の per-node スタイル生成（HtmlDefaultBuilder / HtmlTextBuilder
//   等）はそのまま再利用しつつ、ツリー走査だけを独自実装する。
//
//   主な差分（third_party/.../html/htmlMain.ts に対して）:
//     - 純粋グラフィック部分木（イラスト／アイコン）を 1 枚の PNG に集約し
//       <img> として出力する（pureGraphic.ts の flatten-root 検出を使用）。
//     - <img> は構成 Vector 群の union bounding box で配置する。
//     - PNG は base64 で収集して呼び出し元へ返す（呼び出し元が images[] として
//       サーバ／Claude へ送り、HTML 内の src ファイル名と一致させる）。
//
//   HtmlDefaultBuilder は svelte / styled-components モードでのみ htmlMain の
//   module 状態（cssCollection 等）を参照する。本実装は html モード固定のため、
//   それらの経路には到達せず、generator を独自に持っても副作用はない。
// ---------------------------------------------------------------------------
import type { PluginSettings, HTMLSettings } from 'types';
import {
  HtmlDefaultBuilder,
  HtmlTextBuilder,
  htmlAutoLayoutProps,
  formatWithJSX,
  getVisibleNodes,
  indentString,
  nodeHasImageFill,
  getPlaceholderImage,
  addWarning,
} from 'figmatocode/htmlBuilders';
import { buildFlattenRootMap, FlattenRootRef } from './pureGraphic';
import { FigmaImageData, uint8ArrayToBase64, uniqueFileName } from './imageUtils';

export interface CustomHtmlOutput {
  html: string;
  css: string;
  /** flatten-root から書き出したイラスト／アイコン画像 */
  images: FigmaImageData[];
}

// エクスポート上限（巨大デザインでの WebSocket 詰まり防止）
const MAX_IMAGES = 80;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024; // 12 MB

// ── 1 回の生成ごとにリセットされる状態（サンドボックスは単一スレッド） ──────────
let flattenRootMap: Map<string, FlattenRootRef> = new Map();
let collectedImages: FigmaImageData[] = [];
let usedFileNames: Set<string> = new Set();
let fileNameByNodeId: Map<string, string> = new Map();
let totalImageBytes = 0;

/**
 * 指定 id の Figma ノードを PNG エクスポートして base64 を収集し、ファイル名を返す。
 * イラスト集約（flatten-root）と IMAGE フィルの双方から共通で使う。
 * 既出ならキャッシュ、上限超過や失敗なら null（呼び出し側でプレースホルダ）。
 */
async function exportNodeImage(nodeId: string, name: string): Promise<string | null> {
  if (fileNameByNodeId.has(nodeId)) {
    return fileNameByNodeId.get(nodeId)!;
  }
  if (collectedImages.length >= MAX_IMAGES || totalImageBytes >= MAX_TOTAL_BYTES) {
    console.warn('[customHtmlMain] 画像上限に達したためプレースホルダを使用:', name);
    return null;
  }

  try {
    const node = (await figma.getNodeByIdAsync(nodeId)) as (SceneNode & ExportMixin) | null;
    if (!node || typeof node.exportAsync !== 'function') {
      return null;
    }
    const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 1 } });
    if (totalImageBytes + bytes.length > MAX_TOTAL_BYTES) {
      console.warn('[customHtmlMain] サイズ超過のためスキップ:', name);
      return null;
    }

    const fileName = uniqueFileName(name, nodeId, usedFileNames);
    collectedImages.push({
      nodeId,
      nodeName: name,
      fileName,
      data: uint8ArrayToBase64(bytes),
    });
    totalImageBytes += bytes.length;
    fileNameByNodeId.set(nodeId, fileName);
    console.log(`[customHtmlMain] 画像エクスポート: ${name} → ${fileName} (${bytes.length} bytes)`);
    return fileName;
  } catch (err) {
    console.warn('[customHtmlMain] エクスポート失敗:', name, err);
    return null;
  }
}

/**
 * flatten-root に属する兄弟 JSON ノード群（members）を 1 個の <img> に集約する。
 * 配置は members の union bounding box（親座標系・算出済みの x/y/width/height）で決定。
 */
async function renderFlattenRootImg(
  ref: FlattenRootRef,
  members: any[],
  settings: HTMLSettings,
): Promise<string> {
  const left = Math.min(...members.map((m) => m.x));
  const top = Math.min(...members.map((m) => m.y));
  const right = Math.max(...members.map((m) => m.x + m.width));
  const bottom = Math.max(...members.map((m) => m.y + m.height));
  const width = right - left;
  const height = bottom - top;

  const fileName = await exportNodeImage(ref.rootId, ref.rootName);
  const src = fileName ?? getPlaceholderImage(Math.round(width), Math.round(height));

  // 代表ノード: flatten-root 自身が JSON に残っていれば（FRAME 等）それを、
  // 無ければ（GROUP が inline 展開された場合）先頭メンバーを使う。
  const rep = members.find((m) => m.id === ref.rootId) ?? members[0];

  // builder が読む配置関連フィールドを保ったまま、画像として不要なものを無効化する
  const pseudo: any = {
    ...rep,
    type: 'RECTANGLE',
    name: ref.rootName,
    x: left,
    y: top,
    width,
    height,
    rotation: 0,
    layoutSizingHorizontal: 'FIXED',
    layoutSizingVertical: 'FIXED',
    layoutGrow: 0,
    isRelative: false,
  };
  delete pseudo.paddingLeft;
  delete pseudo.paddingTop;
  delete pseudo.paddingRight;
  delete pseudo.paddingBottom;
  delete pseudo.maxWidth;
  delete pseudo.minWidth;
  delete pseudo.maxHeight;
  delete pseudo.minHeight;
  delete pseudo.children;

  const builder = new HtmlDefaultBuilder(pseudo as SceneNode, settings).commonPositionStyles();
  return `\n<img${builder.build()} src="${src}" />`;
}

// ---------------------------------------------------------------------------
// ツリー走査（generator 群）
// ---------------------------------------------------------------------------

/**
 * 出力 HTML 文字列の「最外要素の style="」へ z-index を差し込む。
 * 絶対配置の子は builder.position() で必ず style（position/left/top）を持つため style=" は存在する。
 */
function injectZIndex(html: string, z: number): string {
  const at = html.indexOf('style="');
  if (at === -1) return html; // 念のためのフォールバック（通常到達しない）
  const insertAt = at + 'style="'.length;
  return html.slice(0, insertAt) + `z-index: ${z}; ` + html.slice(insertAt);
}

const htmlWidgetGenerator = async (
  sceneNode: ReadonlyArray<SceneNode>,
  settings: HTMLSettings,
  sortByPosition = false,
): Promise<string> => {
  const visible = getVisibleNodes(sceneNode);

  // paintIndex = 元の z-order（visible 内の index、小さいほど背面）。
  // ソートしても重なり順を z-index で保持するために記録する。
  const indexed = visible.map((node, i) => ({ node, paintIndex: i }));

  // layoutMode: NONE の絶対配置コンテナのみ (top, left) 昇順に安定ソートし、
  // DOM ソース順を reading order に一致させる。autolayout は元の flow 順を維持。
  const order = sortByPosition
    ? [...indexed].sort((a, b) => {
        const ay = (a.node as any).y ?? 0;
        const by = (b.node as any).y ?? 0;
        if (ay !== by) return ay - by;
        return ((a.node as any).x ?? 0) - ((b.node as any).x ?? 0);
      })
    : indexed;

  const parts: Promise<string>[] = [];
  const seenRoots = new Set<string>();

  for (const { node, paintIndex } of order) {
    const ref = flattenRootMap.get((node as any).id);
    if (ref) {
      // 同一 flatten-root は最初に出会った位置で 1 回だけ <img> 化する
      if (seenRoots.has(ref.rootId)) continue;
      seenRoots.add(ref.rootId);
      const members = indexed.filter(
        (m) => flattenRootMap.get((m.node as any).id)?.rootId === ref.rootId,
      );
      // クラスタが元々あった最背面レイヤーに合わせる
      const z = Math.min(...members.map((m) => m.paintIndex));
      const html = renderFlattenRootImg(ref, members.map((m) => m.node) as any[], settings);
      parts.push(sortByPosition ? html.then((h) => injectZIndex(h, z)) : html);
    } else {
      const html = convertNode(node, settings);
      parts.push(sortByPosition ? html.then((h) => injectZIndex(h, paintIndex)) : html);
    }
  }

  return (await Promise.all(parts)).join('');
};

const convertNode = async (node: SceneNode, settings: HTMLSettings): Promise<string> => {
  switch ((node as any).type) {
    case 'RECTANGLE':
    case 'ELLIPSE':
      return await htmlContainer(node as any, '', [], settings);
    case 'GROUP':
      return await htmlGroup(node as any, settings);
    case 'FRAME':
    case 'COMPONENT':
    case 'INSTANCE':
    case 'COMPONENT_SET':
    case 'SLOT':
      return await htmlFrame(node as any, settings);
    case 'SECTION':
      return await htmlSection(node as any, settings);
    case 'TEXT':
      return htmlText(node as any, settings);
    case 'LINE':
      return htmlLine(node as any, settings);
    case 'VECTOR':
      // 通常 flatten-root として <img> 化されるため到達しないが、フォールバックとして
      // 矩形コンテナ扱いで描画する。
      return await htmlContainer({ ...(node as any), type: 'RECTANGLE' }, '', [], settings);
    default:
      addWarning(`${(node as any).type} node is not supported`);
      return '';
  }
};

const htmlGroup = async (node: any, settings: HTMLSettings): Promise<string> => {
  if (node.width < 0 || node.height <= 0 || !node.children || node.children.length === 0) {
    return '';
  }
  const builder = new HtmlDefaultBuilder(node, settings).commonPositionStyles();
  if (builder.styles) {
    const attr = builder.build();
    const generator = await htmlWidgetGenerator(node.children, settings, true);
    return `\n<div${attr}>${indentString(generator)}\n</div>`;
  }
  return await htmlWidgetGenerator(node.children, settings, true);
};

const htmlText = (node: any, settings: HTMLSettings): string => {
  const layoutBuilder = new HtmlTextBuilder(node, settings)
    .commonPositionStyles()
    .textTrim()
    .textAlignHorizontal()
    .textAlignVertical();

  const styledHtml = layoutBuilder.getTextSegments(node);

  let content = '';
  if (styledHtml.length === 1) {
    layoutBuilder.addStyles(styledHtml[0].style);
    content = styledHtml[0].text;
    const additionalTag =
      styledHtml[0].openTypeFeatures.SUBS === true
        ? 'sub'
        : styledHtml[0].openTypeFeatures.SUPS === true
          ? 'sup'
          : '';
    if (additionalTag) {
      content = `<${additionalTag}>${content}</${additionalTag}>`;
    }
  } else {
    content = styledHtml
      .map((style) => {
        const tag =
          style.openTypeFeatures.SUBS === true
            ? 'sub'
            : style.openTypeFeatures.SUPS === true
              ? 'sup'
              : 'span';
        return `<${tag} style="${style.style}">${style.text}</${tag}>`;
      })
      .join('');

    // textAlignVertical() が display:flex; flex-direction:column を付与すると、複数 span が
    // それぞれ縦並びの flex item になり、segment 境界ごとに改行され、span 内の <br/> による
    // 本来の改行が無視される。span を inline フローへ戻すため、単一のラッパ div に包む
    // （縦中央寄せはラッパ 1 個に対して効く）。
    if (node.textAlignVertical && node.textAlignVertical !== 'TOP') {
      content = `<div>${content}</div>`;
    }
  }

  return `\n<div${layoutBuilder.build()}>${content}</div>`;
};

const htmlFrame = async (node: any, settings: HTMLSettings): Promise<string> => {
  const childrenStr = await htmlWidgetGenerator(node.children, settings, node.layoutMode === 'NONE');
  if (node.layoutMode !== 'NONE') {
    const rowColumn = htmlAutoLayoutProps(node, settings);
    return await htmlContainer(node, childrenStr, rowColumn, settings);
  }
  return await htmlContainer(node, childrenStr, [], settings);
};

const htmlContainer = async (
  node: any,
  children: string,
  additionalStyles: string[],
  settings: HTMLSettings,
): Promise<string> => {
  if (node.width <= 0 || node.height <= 0) {
    return children;
  }

  const builder = new HtmlDefaultBuilder(node, settings)
    .commonPositionStyles()
    .commonShapeStyles();

  let tag = 'div';
  let src = '';

  if (nodeHasImageFill(node)) {
    const hasChildren = 'children' in node && node.children && node.children.length > 0;
    if (hasChildren) {
      // 子を含む IMAGE フィルは export すると子まで焼き込まれてしまう
      // （inspect capability では子の一時非表示ができない）。プレースホルダを使用。
      const imgUrl = getPlaceholderImage(node.width, node.height);
      builder.addStyles(formatWithJSX('background-image', false, `url(${imgUrl})`));
    } else {
      // 葉の IMAGE フィル（写真・スクショ等）は実ファイルにエクスポートして参照する。
      const fileName = await exportNodeImage(node.id, node.name);
      tag = 'img';
      src = ` src="${fileName ?? getPlaceholderImage(node.width, node.height)}"`;
    }
  }

  const build = builder.build(additionalStyles);

  if (children) {
    return `\n<${tag}${build}${src}>${indentString(children)}\n</${tag}>`;
  } else if (tag === 'img') {
    return `\n<${tag}${build}${src} />`;
  } else {
    return `\n<${tag}${build}${src}></${tag}>`;
  }
};

const htmlSection = async (node: any, settings: HTMLSettings): Promise<string> => {
  const childrenStr = await htmlWidgetGenerator(node.children, settings, true);
  const builder = new HtmlDefaultBuilder(node, settings)
    .size()
    .position()
    .applyFillsToStyle(node.fills, 'background');

  if (childrenStr) {
    return `\n<div${builder.build()}>${indentString(childrenStr)}\n</div>`;
  }
  return `\n<div${builder.build()}></div>`;
};

const htmlLine = (node: any, settings: HTMLSettings): string => {
  const builder = new HtmlDefaultBuilder(node, settings)
    .commonPositionStyles()
    .commonShapeStyles();
  return `\n<div${builder.build()}></div>`;
};

// ---------------------------------------------------------------------------
// エントリポイント
// ---------------------------------------------------------------------------

/**
 * @param sceneNode nodesToJSON が返した JSON ノード配列
 * @param settings  プラグイン設定（framework: 'HTML'）
 * @param figmaRoot 元の選択 Figma ノード（GROUP 構造が保たれている。flatten-root 検出と
 *                  PNG エクスポートに使用）
 */
export const customHtmlMain = async (
  sceneNode: Array<SceneNode>,
  settings: PluginSettings,
  figmaRoot: SceneNode,
): Promise<CustomHtmlOutput> => {
  // 状態リセット
  flattenRootMap = buildFlattenRootMap(figmaRoot);
  collectedImages = [];
  usedFileNames = new Set();
  fileNameByNodeId = new Map();
  totalImageBytes = 0;

  let htmlContent = await htmlWidgetGenerator(sceneNode, settings);
  if (htmlContent.startsWith('\n')) {
    htmlContent = htmlContent.slice(1);
  }

  return { html: htmlContent, css: '', images: collectedImages };
};
