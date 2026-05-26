import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

const __dirname = path.dirname(new URL(import.meta.url).pathname);

export default defineConfig({
  root: './ui-src',
  plugins: [react(), viteSingleFile()],
  build: {
    target: 'es2017',
    // vite-plugin-singlefile がすべてのアセットをインライン化する
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 100_000_000,
    cssCodeSplit: false,
    // Vite 8 は outDir が root(ui-src/) の親ディレクトリになることを禁止しているため
    // 兄弟ディレクトリ ui-dist/ を中間出力先にする。
    // manifest.json は "ui": "ui-dist/index.html" を指している。
    outDir: '../ui-dist',
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared/src'),
    },
  },
});
