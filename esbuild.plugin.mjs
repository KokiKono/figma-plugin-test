/**
 * esbuild bundler for the Figma plugin main thread (code.ts → code.js)
 *
 * Why esbuild instead of plain tsc?
 *   code.ts now imports FigmaToCode (third_party/FigmaToCode/packages/backend)
 *   to generate HTML/CSS from selected nodes. tsc with module:"none" cannot
 *   resolve those imports; esbuild bundles everything into one IIFE script
 *   that the Figma sandbox can execute.
 */

import * as esbuild from 'esbuild';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const buildOptions = {
  entryPoints: ['plugin/code.ts'],
  bundle: true,
  outfile: 'dist/code.js',

  // Figma plugins run in a browser-like sandbox with global `figma` available.
  // "neutral" keeps both browser-style globals and avoids injecting Node shims.
  platform: 'neutral',
  target: 'es2017',

  // IIFE so the bundled code is a self-contained script (no require/import).
  format: 'iife',

  // Module aliases — esbuild aliases take precedence over tsconfig.json paths,
  // so the "figmatocode/*" virtual packages resolve to the actual FigmaToCode
  // source files (not to the .d.ts stubs used for TypeScript type-checking).
  alias: {
    // FigmaToCode's internal workspace package
    types: resolve(__dirname, 'third_party/FigmaToCode/packages/types/src/index.ts'),
    // Virtual package names used in code.ts (TypeScript sees .d.ts; esbuild sees real source)
    'figmatocode/nodesToJSON': resolve(
      __dirname,
      'third_party/FigmaToCode/packages/backend/src/altNodes/jsonNodeConversion.ts',
    ),
    'figmatocode/htmlMain': resolve(
      __dirname,
      'third_party/FigmaToCode/packages/backend/src/html/htmlMain.ts',
    ),
    // FigmaToCode ビルダー群バレル（customHtmlMain.ts が使用）
    'figmatocode/htmlBuilders': resolve(__dirname, 'plugin/vendor/ftcBuilders.ts'),
  },

  // "react" / "react-dom" appear only as string literals in generated code
  // (e.g. `'import React from "react"'`), not as actual runtime imports.
  external: ['react', 'react-dom'],

  logLevel: 'info',

  // Suppress "Cannot find base config file tsconfig/base.json" from the
  // FigmaToCode submodule's tsconfig.json (its monorepo workspace package
  // is not installed here; esbuild ignores the missing extends at runtime).
  logOverride: {
    'tsconfig.json': 'silent',
  },
};

if (watch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('[esbuild] Watching code.ts for changes...');
} else {
  await esbuild.build(buildOptions);
}
