import { Body, Controller, Logger, Post } from '@nestjs/common';
import { exec } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** HTML 内の <img src> と対応する画像（base64） */
interface PreviewImage {
  fileName: string;
  data: string;
}

/** POST /preview のリクエストボディ（shared: PreviewRequest と対応） */
interface PreviewBody {
  nodeId: string;
  nodeName: string;
  html: string;
  css: string;
  images?: PreviewImage[];
}

/**
 * customHtmlMain の生成結果を自己完結 HTML として /tmp に保存し、
 * デフォルトブラウザで開く。「HTML化の確認」ボタンから呼ばれる。
 */
@Controller('preview')
export class PreviewController {
  private readonly logger = new Logger(PreviewController.name);

  @Post()
  save(@Body() body: PreviewBody): { ok: boolean; path?: string; error?: string } {
    const { nodeId, nodeName, html, css, images } = body ?? ({} as PreviewBody);
    if (!html) {
      return { ok: false, error: 'html が空です' };
    }

    const safeNodeId = (nodeId || 'node').replace(/[:/]/g, '-');
    const filePath = path.join(os.tmpdir(), `figma-preview-${safeNodeId}.html`);

    try {
      const doc = this.buildDocument(nodeName || nodeId, html, css || '', images ?? []);
      fs.writeFileSync(filePath, doc, 'utf8');
      this.logger.log(`Preview saved: ${filePath} (${doc.length} chars)`);
      this.openInBrowser(filePath);
      return { ok: true, path: filePath };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to save preview: ${message}`);
      return { ok: false, error: message };
    }
  }

  /**
   * css を <style> 化し、<img src="fileName"> を data URI に差し替えて
   * 自己完結した HTML ドキュメントを組み立てる。
   */
  private buildDocument(
    title: string,
    html: string,
    css: string,
    images: PreviewImage[],
  ): string {
    let body = html;
    let style = css;
    for (const img of images) {
      if (!img.fileName || !img.data) continue;
      const dataUri = `data:image/png;base64,${img.data}`;
      // src="fileName" / src='fileName' / url(fileName) のいずれも差し替える
      const escaped = img.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(escaped, 'g');
      body = body.replace(re, dataUri);
      style = style.replace(re, dataUri);
    }

    const safeTitle = title.replace(/[<>&]/g, (c) =>
      c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;',
    );

    return [
      '<!doctype html>',
      '<html lang="ja">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<title>${safeTitle} — customHtmlMain preview</title>`,
      '<style>',
      '  body { margin: 0; background: #e5e5e5; }',
      style,
      '</style>',
      '</head>',
      '<body>',
      body,
      '</body>',
      '</html>',
      '',
    ].join('\n');
  }

  /** macOS は `open`、他プラットフォームでも標準コマンドで既定ブラウザを開く。 */
  private openInBrowser(filePath: string): void {
    const opener =
      process.platform === 'darwin'
        ? 'open'
        : process.platform === 'win32'
          ? 'start ""'
          : 'xdg-open';
    exec(`${opener} "${filePath}"`, (err) => {
      if (err) {
        this.logger.warn(`Browser could not be opened: ${err.message}`);
      } else {
        this.logger.log(`Preview opened in browser: ${filePath}`);
      }
    });
  }
}
