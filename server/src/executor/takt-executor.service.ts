import { Injectable, Logger } from '@nestjs/common';
import { exec, execSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { which } from './which';

export interface TaktExecuteOptions {
  /** タスク内容（プロンプト全文）— tempfile 経由で渡される */
  task: string;
  /** タスクが書き込まれた tempfile のパス（savePrompt() で生成済み）*/
  promptFile: string;
  cwd?: string;
  /** ブランチ名（-b {branch}）*/
  branch?: string;
  /** workflow 名（-w {workflow}、省略時は 'default'）*/
  workflow?: string;
  /** provider 名（--provider {provider}）*/
  provider?: string;
}

const TAKT_LOG_FILE = path.join(os.tmpdir(), 'takt-figma-output.log');

// ANSI color codes
const C = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  cyan:   '\x1b[36m',
  green:  '\x1b[32m',
  red:    '\x1b[31m',
  yellow: '\x1b[33m',
};

@Injectable()
export class TaktExecutorService {
  private readonly logger = new Logger(TaktExecutorService.name);

  private currentProc: ReturnType<typeof spawn> | null = null;

  execute(
    opts: TaktExecuteOptions,
    onChunk: (chunk: string) => void,
    onFormatted?: (text: string) => void,
  ): Promise<{ exitCode: number; elapsedMs: number }> {
    return new Promise((resolve, reject) => {
      const taktPath = this.resolveTaktPath();
      const cwd = opts.cwd ?? process.cwd();
      const workflow = opts.workflow || 'default';
      const startTime = Date.now();

      this.logger.log(`Spawning takt: workflow=${workflow}, cwd=${cwd}`);

      // ── ログファイルをリセット ──────────────────────────────────────────
      const header =
        `${C.yellow}${'━'.repeat(60)}${C.reset}\n` +
        `${C.bold} takt Execution${C.reset}\n` +
        `${C.dim} cwd      : ${cwd}${C.reset}\n` +
        (opts.branch ? `${C.dim} branch  : ${opts.branch}${C.reset}\n` : '') +
        `${C.dim} workflow : ${workflow}${C.reset}\n` +
        (opts.provider ? `${C.dim} provider: ${opts.provider}${C.reset}\n` : '') +
        `${C.dim} time     : ${new Date().toLocaleString('ja-JP')}${C.reset}\n` +
        `${C.yellow}${'━'.repeat(60)}${C.reset}\n\n`;

      fs.writeFileSync(TAKT_LOG_FILE, header, 'utf8');
      const logStream = fs.createWriteStream(TAKT_LOG_FILE, { flags: 'a' });

      this.openTerminalWindow(TAKT_LOG_FILE);

      // ── ブランチ確認・checkout ────────────────────────────────────────
      // takt --pipeline -b は既存ブランチに対して git checkout -b を試みて失敗する。
      // ブランチが既に存在する場合は git checkout してから --skip-git で takt を実行する。
      let gitLog = '';
      let skipGit = false;
      if (opts.branch) {
        const branchExists = this.checkBranchExists(opts.branch, cwd);
        if (branchExists) {
          gitLog = this.gitCheckout(opts.branch, cwd);
          skipGit = true;
          this.logger.log(`Branch ${opts.branch} exists → git checkout + --skip-git`);
        } else {
          this.logger.log(`Branch ${opts.branch} not found → takt -b ${opts.branch}`);
        }
      }
      if (gitLog) {
        logStream.write(gitLog + '\n');
        onFormatted?.(this.stripAnsi(gitLog) + '\n');
      }

      // ── takt コマンド構築（shell 経由で promptFile を展開）──────────────
      // $(cat ...) をダブルクォートで囲まないとプロンプト内の -xxx がオプション扱いになる
      const safePath = opts.promptFile.replace(/'/g, "'\\''"); // パス内の ' をエスケープ
      const taktArgs = [
        '--pipeline',
        '-w', workflow,
        // 既存ブランチは git checkout 済みなので --skip-git、新規なら -b で作成
        ...(opts.branch && !skipGit ? ['-b', opts.branch] : []),
        ...(skipGit ? ['--skip-git'] : []),
        ...(opts.provider ? ['--provider', opts.provider] : []),
        `--task "$(cat '${safePath}')"`,
      ];
      const cmd = `${JSON.stringify(taktPath)} ${taktArgs.join(' ')}`;

      this.logger.log(`Command: sh -c "${cmd}"`);

      const proc = this.currentProc = spawn('sh', ['-c', cmd], {
        cwd,
        env: { ...process.env, FORCE_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      proc.stdout.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        onChunk(text);
        logStream.write(text);
        onFormatted?.(this.stripAnsi(text));
      });

      proc.stderr.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        this.logger.warn(`[stderr] ${text}`);
        onChunk(`[stderr] ${text}`);
        logStream.write(`${C.red}[stderr] ${text}${C.reset}`);
        onFormatted?.(this.stripAnsi(`[stderr] ${text}`));
      });

      proc.on('close', (code, signal) => {
        this.currentProc = null;
        const exitCode = code ?? (signal ? -1 : 0);
        const elapsedMs = Date.now() - startTime;
        const elapsedSec = (elapsedMs / 1000).toFixed(1);
        const footer = signal
          ? `\n${C.red}${'━'.repeat(60)}\n stopped: ${signal}\n elapsed: ${elapsedSec}s\n${'━'.repeat(60)}${C.reset}\n`
          : exitCode === 0
            ? `\n${C.green}${'━'.repeat(60)}\n exit code: 0\n elapsed: ${elapsedSec}s\n${'━'.repeat(60)}${C.reset}\n`
            : `\n${C.red}${'━'.repeat(60)}\n exit code: ${exitCode}\n elapsed: ${elapsedSec}s\n${'━'.repeat(60)}${C.reset}\n`;
        logStream.write(footer);
        logStream.end();
        this.logger.log(signal ? `takt stopped (${signal})` : `takt exited with code ${exitCode} in ${elapsedSec}s`);
        resolve({ exitCode, elapsedMs });
      });

      proc.on('error', (err) => {
        this.currentProc = null;
        this.logger.error(`Failed to start takt: ${err.message}`);
        logStream.end();
        reject(err);
      });
    });
  }

  abort(): void {
    if (this.currentProc) {
      this.logger.log('Aborting takt process...');
      this.currentProc.kill('SIGTERM');
    }
  }

  // takt --pipeline は非インタラクティブなので stdin は不要
  sendInput(_text: string): void {
    this.logger.warn('sendInput() called on TaktExecutorService (no-op)');
  }

  /** 指定ブランチが git リポジトリに存在するか確認する */
  private checkBranchExists(branch: string, cwd: string): boolean {
    try {
      const result = execSync(`git branch --list ${branch}`, { cwd, encoding: 'utf8' });
      return result.trim().length > 0;
    } catch {
      return false;
    }
  }

  /** 既存ブランチへ checkout する（takt --skip-git 使用時の事前処理）*/
  private gitCheckout(branch: string, cwd: string): string {
    try {
      execSync(`git checkout ${branch}`, { cwd, encoding: 'utf8' });
      const msg = `${C.green}✔ git checkout ${branch}${C.reset}`;
      this.logger.log(`git checkout ${branch}: ok`);
      return msg;
    } catch (e) {
      const msg = `${C.red}✘ git checkout ${branch} failed: ${String(e)}${C.reset}`;
      this.logger.error(`git checkout failed: ${String(e)}`);
      return msg;
    }
  }

  /**
   * takt の実行ファイルパスを解決する。
   * nodenv シムが返る場合、実際にインストールされているバージョンのバイナリを探す。
   * TAKT_PATH 環境変数でオーバーライド可能。
   */
  private resolveTaktPath(): string {
    if (process.env.TAKT_PATH) return process.env.TAKT_PATH;

    const candidate = which('takt');

    // nodenv シム以外（フルパスで実在）ならそのまま返す
    if (!candidate.includes('shims') && fs.existsSync(candidate)) {
      return candidate;
    }

    // nodenv シムの場合: ~/.nodenv/versions/*/bin/takt から実体を探す
    try {
      const result = execSync(
        'ls ~/.nodenv/versions/*/bin/takt 2>/dev/null | head -1',
        { encoding: 'utf8', shell: '/bin/sh' },
      ).trim();
      if (result && fs.existsSync(result)) {
        this.logger.log(`takt resolved via nodenv: ${result}`);
        return result;
      }
    } catch { /* ignore */ }

    return candidate;
  }

  private stripAnsi(s: string): string {
    return s.replace(/\[[0-9;]*m/g, '');
  }

  private openTerminalWindow(logFile: string): void {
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
        this.logger.log(`takt output → Terminal (${logFile})`);
      }
    });
  }
}
