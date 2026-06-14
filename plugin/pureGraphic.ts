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

// ---------------------------------------------------------------------------
// グラフィックバッジ（多片グラフィック＋短い重畳テキスト）の検出
//
//   「最大◯◯円OFF」のような価格バッジは、複数の独立したベクターグループに
//   小さなライブテキスト（"最大" 等）が重なって構成される。TEXT を含むため
//   isPureGraphicSubtree では集約されず、各ベクターグループが個別 <img> に
//   分裂し、テキストが浮いてしまう（断片化）。これを 1 枚の画像（テキスト焼き込み）
//   に集約するための判定。単一グラフィック＋テキスト（背景 1 枚＋上にテキスト）は
//   現状正しく合成されるため対象外とする（cluster >= 2 を主条件にする）。
// ---------------------------------------------------------------------------

const BADGE_MAX_TEXT_NODES = 3;
const BADGE_MAX_TEXT_CHARS = 12;
const BADGE_MAX_WIDTH = 280;
const BADGE_MAX_HEIGHT = 160;

type BadgeScan = {
  /** IMAGE フィル・非対応型を含まない（許可: グラフィック / コンテナ / TEXT） */
  ok: boolean;
  hasImageFill: boolean;
  textNodeCount: number;
  /** 可視 TEXT ノードの文字数合計 */
  totalTextChars: number;
  /** 部分木内の VECTOR / BOOLEAN_OPERATION の数 */
  vectorCount: number;
  /** 極大グラフィッククラスタ（isPureGraphicSubtree な部分木）の数 */
  graphicClusterCount: number;
};

const EMPTY_BADGE_SCAN: BadgeScan = {
  ok: true,
  hasImageFill: false,
  textNodeCount: 0,
  totalTextChars: 0,
  vectorCount: 0,
  graphicClusterCount: 0,
};

/**
 * 部分木を 1 回走査し、バッジ判定に必要な集計を返す。
 * - 純粋グラフィックな子は「極大クラスタ 1 個」として数え、それ以下は降りない
 *   （ネストしたベクター群の二重計上を防ぐ）。
 * - 純粋グラフィックでない子は再帰して TEXT / 深い混在を拾う。
 */
function badgeScan(node: SceneNode): BadgeScan {
  if (node.visible === false) {
    return { ...EMPTY_BADGE_SCAN };
  }

  if (hasImageFill(node)) {
    return { ...EMPTY_BADGE_SCAN, ok: false, hasImageFill: true };
  }

  const type = node.type;

  if (type === 'TEXT') {
    const chars = (node as TextNode).characters?.length ?? 0;
    return { ...EMPTY_BADGE_SCAN, textNodeCount: 1, totalTextChars: chars };
  }

  if (GRAPHIC_PRIMITIVE_TYPES.has(type)) {
    return {
      ...EMPTY_BADGE_SCAN,
      vectorCount: type === 'VECTOR' || type === 'BOOLEAN_OPERATION' ? 1 : 0,
    };
  }

  if (GRAPHIC_CONTAINER_TYPES.has(type) && 'children' in node) {
    const acc: BadgeScan = { ...EMPTY_BADGE_SCAN };
    for (const child of (node as ChildrenMixin).children as SceneNode[]) {
      if (isPureGraphicSubtree(child)) {
        // 極大グラフィッククラスタ 1 個。以下へは降りない。
        acc.graphicClusterCount += 1;
        acc.vectorCount += 1;
        continue;
      }
      const r = badgeScan(child);
      if (!r.ok) {
        return { ...EMPTY_BADGE_SCAN, ok: false, hasImageFill: r.hasImageFill };
      }
      acc.textNodeCount += r.textNodeCount;
      acc.totalTextChars += r.totalTextChars;
      acc.vectorCount += r.vectorCount;
      acc.graphicClusterCount += r.graphicClusterCount;
    }
    return acc;
  }

  // TEXT 以外の非グラフィック型（SLICE 等）は不可
  return { ...EMPTY_BADGE_SCAN, ok: false };
}

/**
 * ノード以下が「グラフィックバッジ部分木」か判定する。
 * 多片グラフィック（クラスタ >= 2 もしくはベクター >= 2）に、短い重畳テキスト
 * （ノード数・文字数とも少量）が乗ったバッジサイズの部分木のみ true。
 * 単一グラフィック＋テキストや、テキスト主体のカードは false。
 */
export function isGraphicBadgeSubtree(node: SceneNode): boolean {
  if (!GRAPHIC_CONTAINER_TYPES.has(node.type) || !('children' in node)) {
    return false;
  }
  // 純粋グラフィック部分木は専用経路が所有する
  if (isPureGraphicSubtree(node)) {
    return false;
  }

  const w = node.width;
  const h = node.height;
  if (w <= 0 || h <= 0 || w > BADGE_MAX_WIDTH || h > BADGE_MAX_HEIGHT) {
    return false;
  }

  const s = badgeScan(node);
  if (!s.ok || s.hasImageFill) {
    return false;
  }

  // 多片グラフィック要件（壊れる多片バッジのみを対象に絞る）
  if (s.graphicClusterCount < 2 && s.vectorCount < 2) {
    return false;
  }

  // 短い重畳テキストのみ許可
  if (s.textNodeCount === 0 || s.textNodeCount > BADGE_MAX_TEXT_NODES) {
    return false;
  }
  if (s.totalTextChars > BADGE_MAX_TEXT_CHARS) {
    return false;
  }

  return true;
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

    if (isPureGraphicSubtree(node) || isGraphicBadgeSubtree(node)) {
      registerSubtree(node, { rootId: node.id, rootName: node.name }, map);
      return; // これ以下は集約済み（テキスト含む）。降りない。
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
