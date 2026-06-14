// ---------------------------------------------------------------------------
// 画像エクスポート共通ユーティリティ
//   code.ts と customHtmlMain.ts の双方から利用する。
//   Figma サンドボックス内で動作するため DOM lib（btoa 等）には依存しない。
// ---------------------------------------------------------------------------

/** code.ts → UI / customHtmlMain → code.ts で共有する画像データ */
export type FigmaImageData = {
  nodeId: string;
  nodeName: string;
  fileName: string;
  /** Base64 エンコードされた PNG バイナリデータ */
  data: string;
};

/**
 * Uint8Array を Base64 文字列に変換する。
 * btoa は DOM lib 依存のため、RFC 4648 に準拠した手動実装を使用する。
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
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
export function nodeNameToFileName(name: string): string {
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
 * usedNames に既出のファイル名が含まれる場合に nodeId を付与して衝突を避ける。
 * 確定したファイル名を返し、usedNames に登録する。
 */
export function uniqueFileName(
  baseName: string,
  nodeId: string,
  usedNames: Set<string>,
): string {
  let fileName = nodeNameToFileName(baseName);
  if (usedNames.has(fileName)) {
    const base = fileName.slice(0, -4); // remove .png
    fileName = base + '-' + nodeId.replace(/[:/]/g, '') + '.png';
  }
  usedNames.add(fileName);
  return fileName;
}
