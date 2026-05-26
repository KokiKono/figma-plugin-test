import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import type { FigmaImage, ImplementRequest, ServerMessage } from '@figma-plugin-test/shared';
import { ExecutorService } from '../executor/executor.service';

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

  constructor(private readonly executor: ExecutorService) {}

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

    const prompt = this.buildPrompt(request, savedImages);

    let exitCode: number;
    let elapsedMs: number | undefined;
    try {
      ({ exitCode, elapsedMs } = await this.executor.execute(
        {
          prompt,
          cwd: request.cwd || undefined,
          branch: request.branch || undefined,
          gitMode: request.gitMode || 'checkout',
        },
        (chunk) => { send({ type: 'output', chunk }); },
        (chunk) => { send({ type: 'claude_log', chunk }); },
      ));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Execution error: ${message}`);
      send({ type: 'error', message });
      return;
    }

    send({ type: 'done', exitCode, elapsedMs });
  }

  /** 実行中の claude プロセスを中断する */
  abort(): void {
    this.executor.abort();
  }

  /** 実行中の claude プロセスの stdin へテキストを送る */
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

  private buildPrompt(req: ImplementRequest, savedImages: SavedImage[] = []): string {
    const lines = [
      `You are a frontend engineer implementing a React component from a Figma design.`,
      ``,
      `Node information:`,
      `- Name: ${req.nodeName}`,
      `- Type: ${req.nodeType}`,
      `- ID:   ${req.nodeId}`,
      ``,
      req.plan,
    ];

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

    lines.push(
      ``,
      `Please implement the component now. Follow the existing project conventions.`,
    );

    return lines.join('\n');
  }
}
