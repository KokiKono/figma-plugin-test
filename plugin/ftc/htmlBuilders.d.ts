/**
 * Typed declarations for the FigmaToCode builder barrel (vendor/ftcBuilders.ts).
 *
 * Used by TypeScript for type-checking customHtmlMain.ts.
 * esbuild resolves the actual implementation via alias config in esbuild.plugin.mjs,
 * bypassing these declarations entirely.
 */
import type { HTMLSettings } from 'types';

export interface HtmlTextSegment {
  style: string;
  text: string;
  openTypeFeatures: { [key: string]: boolean };
  className?: string;
  componentName?: string;
}

export declare class HtmlDefaultBuilder {
  styles: Array<string>;
  data: Array<string>;
  node: SceneNode;
  settings: HTMLSettings;
  cssClassName: string | null;

  constructor(node: SceneNode, settings: HTMLSettings);

  commonPositionStyles(): this;
  commonShapeStyles(): this;
  position(): this;
  size(): this;
  blend(): this;
  border(settings: HTMLSettings): this;
  shadow(): this;
  blur(): void;
  autoLayoutPadding(): this;
  applyFillsToStyle(
    paintArray: ReadonlyArray<Paint> | PluginAPI['mixed'],
    property: 'text' | 'background',
  ): this;
  addStyles(...newStyles: string[]): void;
  addData(label: string, value?: string): this;
  build(additionalStyle?: Array<string>): string;
}

export declare class HtmlTextBuilder extends HtmlDefaultBuilder {
  constructor(node: TextNode, settings: HTMLSettings);
  textTrim(): this;
  textAlignHorizontal(): this;
  textAlignVertical(): this;
  getTextSegments(node: TextNode): HtmlTextSegment[];
}

export declare function htmlAutoLayoutProps(
  node: SceneNode,
  settings: HTMLSettings,
): string[];

export declare function formatWithJSX(
  property: string,
  isJsx: boolean,
  value: string | number,
): string;

export declare function getVisibleNodes(
  nodes: ReadonlyArray<SceneNode>,
): SceneNode[];

export declare function indentString(str: string, indentLevel?: number): string;

export declare function nodeHasImageFill(node: MinimalFillsMixin): Boolean;

export declare function getPlaceholderImage(w: number, h?: number): string;

export declare function addWarning(message: string): void;
