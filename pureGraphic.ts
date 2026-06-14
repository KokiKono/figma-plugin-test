// ---------------------------------------------------------------------------
// 純粋グラフィック部分木の検出
//
//   イラスト／アイコンのように TEXT を含まず VECTOR・図形のみで構成される部分木を
//   検出し、1 枚の画像（<img>）へ集約するための「flatten-root」を特定する。
//
//   検出は元の Figma SceneNode ツリー（GROUP 構造が保たれている）に対して行う。
//   nodesToJSON は GROUP を inline 展開してしまうため、JSON ツリーでは
//   イラストを構成する VECTOR がバラバラの兄弟になり、まとまりを失うためである。
// ---------------------------------------------------------------------------

/** 単独で許可されるグラフィックプリミティブ型 */
const GRAPHIC_PRIMITIVE_TYPES: ReadonlySet<NodeType> = new Set([
  'VECTOR',
  'BOOLEAN_OPERATION',
  'STAR',
  'POLYGON',
  'LINE',
  'ELLIPSE',
  'RECTANGLE',
]);

/** 子がすべてグラフィックなら許可されるコンテナ型 */
const GRAPHIC_CONTAINER_TYPES: ReadonlySet<NodeType> = new Set([
  'GROUP',
  'FRAME',
  'COMPONENT',
  'INSTANCE',
]);

/** flatten-root の参照情報 */
export type FlattenRootRef = { rootId: string; rootName: string };

/**
 * ノードが IMAGE フィルを持つか。IMAGE フィルは通常の <img> 経路で扱うため、
 * ベクター集約の対象からは除外する。
 */
function hasImageFill(node: SceneNode): boolean {
  if ('fills' in node && Array.isArray(node.fills)) {
    return (node.fills as ReadonlyArray<Paint>).some(
      (f) => f.type === 'IMAGE' && f.visible !== false,
    );
  }
  return false;
}

type ScanResult = { valid: boolean; hasVector: boolean };

/**
 * 部分木を走査し、グラフィックのみで構成されるか（valid）と
 * VECTOR/BOOLEAN_OPERATION を含むか（hasVector）を返す。
 */
function scan(node: SceneNode): ScanResult {
  if (node.visible === false) {
    // 非表示ノードはレンダリングされないため判定に影響させない
    return { valid: true, hasVector: false };
  }

  if (hasImageFill(node)) {
    return { valid: false, hasVector: false };
  }

  const type = node.type;

  if (GRAPHIC_PRIMITIVE_TYPES.has(type)) {
    return {
      valid: true,
      hasVector: type === 'VECTOR' || type === 'BOOLEAN_OPERATION',
    };
  }

  if (GRAPHIC_CONTAINER_TYPES.has(type) && 'children' in node) {
    let hasVector = false;
    for (const child of (node as ChildrenMixin).children as SceneNode[]) {
      const r = scan(child);
      if (!r.valid) {
        return { valid: false, hasVector: false };
      }
      if (r.hasVector) {
        hasVector = true;
      }
    }
    return { valid: true, hasVector };
  }

  // TEXT / SLICE / その他は不可
  return { valid: false, hasVector: false };
}

/**
 * ノード以下が「純粋グラフィック部分木」か判定する。
 * - TEXT / IMAGE フィル / 非グラフィック型を含まない
 * - VECTOR または BOOLEAN_OPERATION を 1 つ以上含む（単なる矩形群を画像化しないため）
 */
export function isPureGraphicSubtree(node: SceneNode): boolean {
  const r = scan(node);
  return r.valid && r.hasVector;
}

/**
 * node とその全子孫の id を flatten-root へマッピングする。
 */
function registerSubtree(
  node: SceneNode,
  ref: FlattenRootRef,
  map: Map<string, FlattenRootRef>,
): void {
  map.set(node.id, ref);
  if ('children' in node) {
    for (const child of (node as ChildrenMixin).children as SceneNode[]) {
      registerSubtree(child, ref, map);
    }
  }
}

/**
 * root を上から走査し、flatten-root（純粋グラフィック部分木の最上位ノード）を検出する。
 * 戻り値は「id → 属する flatten-root」のマップ。
 *
 * - root 自身は対象外（選択ノード全体を 1 枚の画像にしてしまわないため）
 * - flatten-root を見つけたらそれ以下へは降りない（最上位のみを集約単位とする）
 */
export function buildFlattenRootMap(root: SceneNode): Map<string, FlattenRootRef> {
  const map = new Map<string, FlattenRootRef>();

  const walk = (node: SceneNode): void => {
    if (node.visible === false) return;

    if (isPureGraphicSubtree(node)) {
      registerSubtree(node, { rootId: node.id, rootName: node.name }, map);
      return; // これ以下は集約済み。降りない。
    }

    if ('children' in node) {
      for (const child of (node as ChildrenMixin).children as SceneNode[]) {
        walk(child);
      }
    }
  };

  if ('children' in root) {
    for (const child of (root as ChildrenMixin).children as SceneNode[]) {
      walk(child);
    }
  }

  return map;
}
