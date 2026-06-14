// ---------------------------------------------------------------------------
// FigmaToCode ビルダー群バレル（esbuild 専用 / tsc 対象外）
//
//   customHtmlMain.ts は仮想パッケージ "figmatocode/htmlBuilders" としてこれを
//   import する。tsc は plugin/ftc/htmlBuilders.d.ts（型スタブ）を参照し、
//   esbuild は alias でこの実ファイルへ解決する。
//
//   この相対 import 群が third_party の実ソースを引き込み、それらの内部 import
//   も esbuild が transitively に解決する。
//
//   ⚠ モジュール初期化順序に注意:
//     htmlDefaultBuilder ⇄ htmlMain ⇄ htmlTextBuilder は循環依存している。
//     htmlTextBuilder は `class HtmlTextBuilder extends HtmlDefaultBuilder` を
//     持つため、HtmlDefaultBuilder クラスが定義し終わる前に htmlTextBuilder が
//     評価されると "parent class must be constructor" になる。
//     htmlTextBuilder を先に再エクスポートすると、その import 連鎖の中で
//     htmlDefaultBuilder が先に評価し終わってから extends に到達するため安全。
//     （htmlDefaultBuilder を先に書くと htmlMain 経由で htmlTextBuilder が
//       先に評価され、未定義の HtmlDefaultBuilder を extends してしまう。）
//     FigmaToCode の package.json は "sideEffects": false のため htmlMain の
//     副作用 import は drop される。順序はこの再エクスポート順だけで担保する。
// ---------------------------------------------------------------------------
export { HtmlTextBuilder } from '../../third_party/FigmaToCode/packages/backend/src/html/htmlTextBuilder';
export { HtmlDefaultBuilder } from '../../third_party/FigmaToCode/packages/backend/src/html/htmlDefaultBuilder';
export { htmlAutoLayoutProps } from '../../third_party/FigmaToCode/packages/backend/src/html/builderImpl/htmlAutoLayout';
export { formatWithJSX } from '../../third_party/FigmaToCode/packages/backend/src/common/parseJSX';
export { getVisibleNodes } from '../../third_party/FigmaToCode/packages/backend/src/common/nodeVisibility';
export { indentString } from '../../third_party/FigmaToCode/packages/backend/src/common/indentString';
export {
  nodeHasImageFill,
  getPlaceholderImage,
} from '../../third_party/FigmaToCode/packages/backend/src/common/images';
export { addWarning } from '../../third_party/FigmaToCode/packages/backend/src/common/commonConversionWarnings';
