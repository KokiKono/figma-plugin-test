import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { FigmaImage, ImplementRequest, ServerMessage } from '@figma-plugin-test/shared';
import { ExecutorService } from '../executor/executor.service';
import { TaktExecutorService } from '../executor/takt-executor.service';

/** サーバー上に保存した画像情報 */
interface SavedImage {
  nodeId: string;
  nodeName: string;
  fileName: string;
  /** 絶対パス（ファイルシステム上のパス） */
  absolutePath: string;
  /** Web パス（コンポーネントコード内での参照パス） */
  webPath: string;
}

@Injectable()
export class ImplementService {
  private readonly logger = new Logger(ImplementService.name);

  constructor(
    private readonly executor: ExecutorService,
    private readonly taktExecutor: TaktExecutorService,
  ) {}

  /**
   * claude CLI を実行し、出力を ServerMessage ストリームとして通知する。
   */
  async run(
    request: ImplementRequest,
    send: (msg: ServerMessage) => void,
  ): Promise<void> {
    this.logger.log(`Running implementation for node: ${request.nodeName} (${request.nodeId})`);

    // ── 画像を cwd に保存 ──────────────────────────────────────────────────
    const cwd = request.cwd || process.cwd();
    const savedImages = this.saveImages(request.images ?? [], cwd);
    if (savedImages.length > 0) {
      this.logger.log(`Saved ${savedImages.length} image(s) to ${path.join(cwd, 'public', 'images', 'figma-exports')}`);
    }

    // ── スクリーンショットを /tmp に保存 ────────────────────────────────────
    const screenshotPath = this.saveScreenshot(request.screenshot, request.nodeId);
    if (screenshotPath) {
      this.logger.log(`Saved screenshot: ${screenshotPath}`);
    }

    const prompt = this.buildPrompt(request, savedImages, screenshotPath);
    const promptFile = this.savePrompt(prompt, request.nodeId);

    const useTakt = request.executor === 'takt';
    let exitCode: number;
    let elapsedMs: number | undefined;
    try {
      if (useTakt) {
        ({ exitCode, elapsedMs } = await this.taktExecutor.execute(
          {
            task: prompt,
            promptFile,
            cwd: request.cwd || undefined,
            branch: request.branch || undefined,
            workflow: request.taktWorkflow || 'default',
            provider: request.taktProvider || 'claude-sdk',
          },
          (chunk) => { send({ type: 'output', chunk }); },
          (chunk) => { send({ type: 'claude_log', chunk }); },
        ));
      } else {
        ({ exitCode, elapsedMs } = await this.executor.execute(
          {
            prompt,
            cwd: request.cwd || undefined,
            branch: request.branch || undefined,
            gitMode: request.gitMode || 'checkout',
            baseBranch: request.baseBranch || undefined,
          },
          (chunk) => { send({ type: 'output', chunk }); },
          (chunk) => { send({ type: 'claude_log', chunk }); },
        ));
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Execution error: ${message}`);
      send({ type: 'error', message });
      return;
    }

    send({ type: 'done', exitCode, elapsedMs });
  }

  /** 実行中のプロセスを中断する */
  abort(): void {
    this.executor.abort();
    this.taktExecutor.abort();
  }

  /** 実行中のプロセスの stdin へテキストを送る（takt は no-op）*/
  sendInput(text: string): void {
    this.executor.sendInput(text);
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  /**
   * Figma からエクスポートした画像を {cwd}/public/images/figma-exports/ に保存する。
   * Next.js の public/ ディレクトリが標準的な配置先。
   * プロジェクト構造が異なる場合は Claude が適切な場所へ移動する。
   */
  private saveImages(images: FigmaImage[], cwd: string): SavedImage[] {
    if (images.length === 0) return [];

    const imageDir = path.join(cwd, 'public', 'images', 'figma-exports');

    try {
      fs.mkdirSync(imageDir, { recursive: true });
    } catch (err) {
      this.logger.error(`Failed to create image directory: ${imageDir}`, err);
      return [];
    }

    const saved: SavedImage[] = [];
    for (const img of images) {
      try {
        const absolutePath = path.join(imageDir, img.fileName);
        const buffer = Buffer.from(img.data, 'base64');
        fs.writeFileSync(absolutePath, buffer);
        const webPath = '/images/figma-exports/' + img.fileName;
        this.logger.log(`Saved image: ${img.fileName} (${buffer.length} bytes) → ${absolutePath}`);
        saved.push({
          nodeId: img.nodeId,
          nodeName: img.nodeName,
          fileName: img.fileName,
          absolutePath,
          webPath,
        });
      } catch (err) {
        this.logger.warn(`Failed to save image ${img.fileName}:`, err);
      }
    }

    return saved;
  }

  /**
   * 選択ノードのスクリーンショットを /tmp/figma-screenshot-{nodeId}.png に保存する。
   * Claude Code の Read ツールが PNG を視覚的に読めるため、パスをプロンプトに含めるだけで
   * Claude がデザインを目視確認しながら実装できる。
   */
  private saveScreenshot(screenshot: FigmaImage | undefined, nodeId: string): string | null {
    if (!screenshot) return null;
    const safeNodeId = nodeId.replace(/[:/]/g, '-');
    const filePath = path.join(os.tmpdir(), `figma-screenshot-${safeNodeId}.png`);
    try {
      const buffer = Buffer.from(screenshot.data, 'base64');
      fs.writeFileSync(filePath, buffer);
      this.logger.log(`Screenshot saved: ${filePath} (${buffer.length} bytes)`);
      return filePath;
    } catch (err) {
      this.logger.warn('Failed to save screenshot:', err);
      return null;
    }
  }

  private savePrompt(prompt: string, nodeId: string): string {
    const safeNodeId = nodeId.replace(/[:/]/g, '-');
    const filePath = path.join(os.tmpdir(), `figma-prompt-${safeNodeId}.md`);
    try {
      fs.writeFileSync(filePath, prompt, 'utf8');
      this.logger.log(`Prompt saved: ${filePath} (${prompt.length} chars)`);
    } catch (err) {
      this.logger.warn('Failed to save prompt:', err);
    }
    return filePath;
  }

  private buildPrompt(
    req: ImplementRequest,
    savedImages: SavedImage[] = [],
    screenshotPath: string | null = null,
  ): string {
    const lines = [
      `You are a frontend engineer faithfully reproducing a Figma design as a React component.`,
      `The HTML below is a pixel-accurate, absolutely-positioned snapshot exported from Figma:`,
      `it is the source of truth for layout, coordinates, sizes, colors, and typography.`,
      `Reproduce it faithfully rather than redesigning or "improving" it.`,
      ``,
      `Node information:`,
      `- Name: ${req.nodeName}`,
      `- Type: ${req.nodeType}`,
      `- ID:   ${req.nodeId}`,
      ``,
      req.plan,
    ];

    // ── スクリーンショット参照をプロンプトに追加 ──────────────────────────
    if (screenshotPath) {
      lines.push(
        ``,
        `## Figma Design Screenshot`,
        `The complete Figma design screenshot is saved at: \`${screenshotPath}\``,
        `Use it for two things:`,
        `1. **Before coding** — read this file first to understand the layout, spacing,`,
        `   colors, typography, and element hierarchy.`,
        `2. **After coding** — compare your rendered result against this screenshot and fix`,
        `   any discrepancies, especially composite elements (badges, price tags, icons)`,
        `   that may look broken or misassembled.`,
      );
    }

    // ── 保存済み画像のパス情報をプロンプトに追加 ──────────────────────────
    if (savedImages.length > 0) {
      lines.push(
        ``,
        `## Exported Image Assets`,
        `The following images were exported from Figma and saved to \`public/images/figma-exports/\`.`,
        `Use these paths in the component instead of placeholder URLs (https://placehold.co/...).`,
        `If the project uses a different asset directory (e.g., \`src/assets/\`), move files accordingly.`,
        ``,
        `| Figma Layer Name | File Path |`,
        `|-----------------|-----------|`,
      );
      for (const img of savedImages) {
        lines.push(`| \`${img.nodeName}\` | \`${img.webPath}\` |`);
      }
    }

    // ── グラフィック非再構築ルール ──────────────────────────────────────────
    lines.push(
      ``,
      `## Graphics: reproduce, do not redraw`,
      `Every \`<img>\` in the HTML above is an asset already exported faithfully from Figma.`,
      `- Do NOT recreate graphics by hand (no hand-written markup, CSS shapes, inline SVG,`,
      `  emoji, or icon-font substitutes). Place the provided \`<img>\` assets at the given`,
      `  coordinates and sizes.`,
      `- Treat badges, price tags, icons, and illustrations as single, atomic elements.`,
      `  Do NOT decompose or reinterpret them into separate shapes and text.`,
      `- The only URLs you may replace are placeholder URLs (e.g. \`https://placehold.co/...\`).`,
    );

    lines.push(
      ``,
      `Implement the component now. Follow the existing project conventions, but the faithful-`,
      `reproduction rules above take precedence over any stylistic preference.`,
    );

    return lines.join('\n');
  }
}
