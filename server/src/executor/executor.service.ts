import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'child_process';
import { which } from './which';

export interface ExecuteOptions {
  /** `claude` CLI に渡すプロンプト文字列 */
  prompt: string;
  /** 実行ディレクトリ（省略時は process.cwd()）*/
  cwd?: string;
}

@Injectable()
export class ExecutorService {
  private readonly logger = new Logger(ExecutorService.name);

  /**
   * `claude` CLI を子プロセスとして起動し、
   * stdout / stderr のチャンクを onChunk コールバックで逐次通知する。
   *
   * @returns プロセスの終了コード
   */
  execute(
    opts: ExecuteOptions,
    onChunk: (chunk: string) => void,
  ): Promise<number> {
    return new Promise((resolve, reject) => {
      const claudePath = which('claude');
      const cwd = opts.cwd ?? process.cwd();
      this.logger.log(`Spawning: ${claudePath} (cwd=${cwd})`);

      // ターミナルに区切り線を出力
      process.stdout.write(`\n${'─'.repeat(60)}\n`);
      process.stdout.write(`[claude] cwd: ${cwd}\n`);
      process.stdout.write(`${'─'.repeat(60)}\n`);

      const proc = spawn(
        claudePath,
        [
          '--print',        // 非対話モード（--print / -p）
          opts.prompt,
          '--output-format', 'stream-json',
          '--verbose',
        ],
        {
          cwd,
          env: { ...process.env },
          // stdin は不要
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );

      proc.stdout.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        // WebSocket クライアント（Figma UI）へ転送
        onChunk(text);
        // ターミナルにもリアルタイム表示
        process.stdout.write(text);
      });

      proc.stderr.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        this.logger.warn(`[stderr] ${text}`);
        onChunk(`[stderr] ${text}`);
      });

      proc.on('close', (code) => {
        const exitCode = code ?? 0;
        process.stdout.write(`${'─'.repeat(60)}\n`);
        process.stdout.write(`[claude] exit code: ${exitCode}\n`);
        process.stdout.write(`${'─'.repeat(60)}\n\n`);
        this.logger.log(`claude exited with code ${exitCode}`);
        resolve(exitCode);
      });

      proc.on('error', (err) => {
        this.logger.error(`Failed to start claude: ${err.message}`);
        reject(err);
      });
    });
  }
}
