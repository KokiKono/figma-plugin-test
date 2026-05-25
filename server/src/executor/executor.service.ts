import { Injectable, Logger } from '@nestjs/common';
import { exec, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { which } from './which';

export interface ExecuteOptions {
  /** `claude` CLI に渡すプロンプト文字列 */
  prompt: string;
  /** 実行ディレクトリ（省略時は process.cwd()）*/
  cwd?: string;
}

/** Claude の出力を書き込む固定ログファイル */
const CLAUDE_LOG_FILE = path.join(os.tmpdir(), 'claude-figma-output.log');

@Injectable()
export class ExecutorService {
  private readonly logger = new Logger(ExecutorService.name);

  /** 実行中の claude プロセス（中断用） */
  private currentProc: ReturnType<typeof spawn> | null = null;

  /**
   * `claude` CLI を子プロセスとして起動し、
   * stdout / stderr のチャンクを onChunk コールバックで逐次通知する。
   * 出力は専用の Terminal.app ウィンドウにもリアルタイム表示される。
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

      // ── ログファイルを今回の実行分でリセット ──────────────────────────
      const header = [
        '═'.repeat(60),
        ' Claude Execution',
        ` cwd : ${cwd}`,
        ` time: ${new Date().toLocaleString('ja-JP')}`,
        '═'.repeat(60),
        '',
      ].join('\n');
      fs.writeFileSync(CLAUDE_LOG_FILE, header, 'utf8');
      const logStream = fs.createWriteStream(CLAUDE_LOG_FILE, { flags: 'a' });

      // ── Terminal.app で専用ウィンドウを開く ───────────────────────────
      this.openTerminalWindow(CLAUDE_LOG_FILE);

      // ── claude を起動 ─────────────────────────────────────────────────
      const proc = this.currentProc = spawn(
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
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );

      proc.stdout.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        onChunk(text);      // Figma UI へ転送
        logStream.write(text); // ログファイルへ書き込み → Terminal に表示
      });

      proc.stderr.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        this.logger.warn(`[stderr] ${text}`);
        onChunk(`[stderr] ${text}`);
        logStream.write(`[stderr] ${text}`);
      });

      proc.on('close', (code, signal) => {
        this.currentProc = null;
        const exitCode = code ?? (signal ? -1 : 0);
        const footer = [
          '',
          '═'.repeat(60),
          signal ? ` stopped by signal: ${signal}` : ` exit code: ${exitCode}`,
          '═'.repeat(60),
        ].join('\n');
        logStream.write(footer);
        logStream.end();
        this.logger.log(signal ? `claude stopped (${signal})` : `claude exited with code ${exitCode}`);
        resolve(exitCode);
      });

      proc.on('error', (err) => {
        this.currentProc = null;
        this.logger.error(`Failed to start claude: ${err.message}`);
        logStream.end();
        reject(err);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Public helpers
  // ---------------------------------------------------------------------------

  /** 実行中の claude プロセスを SIGTERM で中断する */
  abort(): void {
    if (this.currentProc) {
      this.logger.log('Aborting claude process...');
      this.currentProc.kill('SIGTERM');
      // currentProc は close イベント内で null にリセット
    } else {
      this.logger.warn('abort() called but no process is running');
    }
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  /**
   * macOS の Terminal.app で新しいウィンドウを開き、
   * ログファイルを tail -f でリアルタイム表示する。
   */
  private openTerminalWindow(logFile: string): void {
    // heredoc で osascript に渡す（シングルクォートのエスケープ問題を回避）
    const script = `
tell application "Terminal"
  activate
  do script "tail -n +1 -f '${logFile}'"
end tell
`.trim();

    exec(`osascript -e '${script.replace(/'/g, "'\\''")}'`, (err) => {
      if (err) {
        this.logger.warn(`Terminal window could not be opened: ${err.message}`);
      } else {
        this.logger.log(`Claude output → Terminal (${logFile})`);
      }
    });
  }
}
