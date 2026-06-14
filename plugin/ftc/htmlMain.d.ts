/**
 * Typed declarations for FigmaToCode's htmlMain function.
 *
 * Used by TypeScript for type-checking code.ts.
 * esbuild resolves the actual implementation via alias config in esbuild.plugin.mjs,
 * bypassing these declarations entirely.
 */
import type { PluginSettings } from 'types';

/** Return value of htmlMain(): HTML string + optional external CSS */
export interface HtmlOutput {
  html: string;
  css?: string;
}

/**
 * Generates an HTML string (and optionally a separate CSS block) from Figma nodes.
 *
 * @param sceneNode  Nodes returned by nodesToJSON() (typed as SceneNode[] for compatibility)
 * @param settings   FigmaToCode plugin settings (framework must be 'HTML')
 * @param isPreview  When true, renders a preview-optimised variant (default: false)
 */
export declare function htmlMain(
  sceneNode: Array<SceneNode>,
  settings: PluginSettings,
  isPreview?: boolean,
): Promise<HtmlOutput>;
