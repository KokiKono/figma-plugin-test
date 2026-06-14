/**
 * Typed declarations for FigmaToCode's nodesToJSON function.
 *
 * Used by TypeScript for type-checking code.ts.
 * esbuild resolves the actual implementation via alias config in esbuild.plugin.mjs,
 * bypassing these declarations entirely.
 */
import type { PluginSettings } from 'types';

/**
 * Converts Figma SceneNodes to the JSON REST V1 format used by FigmaToCode's
 * HTML/CSS generators.  Internally calls node.exportAsync({ format: "JSON_REST_V1" }).
 *
 * @param nodes  Selected Figma SceneNodes
 * @param settings  FigmaToCode plugin settings
 * @returns JSON-REST representation of each node (typed as SceneNode[] for compatibility)
 */
export declare function nodesToJSON(
  nodes: ReadonlyArray<SceneNode>,
  settings: PluginSettings,
): Promise<SceneNode[]>;
