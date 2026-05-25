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
      this.logger.log(`Spawning: ${claudePath} (cwd=${opts.cwd ?? process.cwd()})`);

      const proc = spawn(
        claudePath,
        [
          '--print',        // 非対話モード（--print / -p）
          opts.prompt,
          '--output-format', 'stream-json',
          '--verbose',
        ],
        {
          cwd: opts.cwd ?? process.cwd(),
          env: { ...process.env },
          // stdin は不要
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );

      proc.stdout.on('data', (data: Buffer) => {
        onChunk(data.toString('utf8'));
      });

      proc.stderr.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        this.logger.warn(`[stderr] ${text}`);
        onChunk(`[stderr] ${text}`);
      });

      proc.on('close', (code) => {
        const exitCode = code ?? 0;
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
