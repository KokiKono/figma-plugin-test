import { Injectable, Logger } from '@nestjs/common';
import { exec, spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { GitMode } from '@figma-plugin-test/shared';
import { which } from './which';

export interface ExecuteOptions {
  prompt: string;
  cwd?: string;
  /** チェックアウトするブランチ名（省略時はブランチ操作なし）*/
  branch?: string;
  /** git の作業モード（省略時は 'checkout'）*/
  gitMode?: GitMode;
  /** 新規ブランチの派生元ブランチ（省略時は現在の HEAD）*/
  baseBranch?: string;
}

const CLAUDE_LOG_FILE = path.join(os.tmpdir(), 'claude-figma-output.log');

// ANSI color codes
const C = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  cyan:   '\x1b[36m',
  green:  '\x1b[32m',
  red:    '\x1b[31m',
  yellow: '\x1b[33m',
  white:  '\x1b[37m',
};

@Injectable()
export class ExecutorService {
  private readonly logger = new Logger(ExecutorService.name);

  /** 実行中の claude プロセス（中断用） */
  private currentProc: ReturnType<typeof spawn> | null = null;

  /** stream-json の行バッファ */
  private lineBuffer = '';

  /** ストリーミング重複排除用（msgId → blockKey → 送信済み文字数）*/
  private seenBlocks = new Map<string, Map<string, number>>();

  // ---------------------------------------------------------------------------
  // Public
  // ---------------------------------------------------------------------------

  execute(
    opts: ExecuteOptions,
    onChunk: (chunk: string) => void,
    /** processChunk で整形した出力（ANSI 除去済み）のコールバック */
    onFormatted?: (text: string) => void,
  ): Promise<{ exitCode: number; elapsedMs: number }> {
    return new Promise((resolve, reject) => {
      const claudePath = which('claude');
      const cwd = opts.cwd ?? process.cwd();
      this.logger.log(`Spawning: ${claudePath} (cwd=${cwd})`);
      const startTime = Date.now();

      // バッファをリセット
      this.lineBuffer = '';
      this.seenBlocks.clear();

      // ── git 操作（Claude 起動前に直接実行）──────────────────────────
      const gitMode = opts.gitMode ?? 'checkout';
      let effectiveCwd = cwd;
      let gitLog = '';

      if (opts.branch) {
        if (gitMode === 'worktree') {
          const wt = this.gitWorktree(opts.branch, cwd, opts.baseBranch);
          effectiveCwd = wt.worktreePath;
          gitLog = wt.log;
        } else {
          gitLog = this.gitCheckout(opts.branch, cwd, opts.baseBranch);
        }
      }

      // ── ログファイルを今回の実行分でリセット ──────────────────────────
      const header =
        `${C.yellow}${'━'.repeat(60)}${C.reset}\n` +
        `${C.bold} Claude Execution${C.reset}\n` +
        `${C.dim} cwd    : ${effectiveCwd}${C.reset}\n` +
        (opts.branch ? `${C.dim} branch : ${opts.branch}${C.reset}\n` : '') +
        (opts.baseBranch ? `${C.dim} base   : ${opts.baseBranch}${C.reset}\n` : '') +
        `${C.dim} git    : ${gitMode}${C.reset}\n` +
        `${C.dim} time   : ${new Date().toLocaleString('ja-JP')}${C.reset}\n` +
        `${C.yellow}${'━'.repeat(60)}${C.reset}\n` +
        gitLog +
        `\n`;

      fs.writeFileSync(CLAUDE_LOG_FILE, header, 'utf8');
      const logStream = fs.createWriteStream(CLAUDE_LOG_FILE, { flags: 'a' });

      // ── Terminal.app ウィンドウを開く ─────────────────────────────────
      this.openTerminalWindow(CLAUDE_LOG_FILE);

      // ── claude を起動 ─────────────────────────────────────────────────
      const proc = this.currentProc = spawn(
        claudePath,
        ['--print', opts.prompt, '--output-format', 'stream-json', '--verbose'],
        // stdin を pipe にして、UI からのユーザー入力を stdin へ書き込めるようにする
        { cwd: effectiveCwd, env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'] },
      );

      proc.stdout.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        onChunk(text);                                        // Figma UI へ生データ転送
        this.processChunk(text, logStream, onFormatted);     // ログへ整形して書き込み＋UI通知
      });

      proc.stderr.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        this.logger.warn(`[stderr] ${text}`);
        onChunk(`[stderr] ${text}`);
        logStream.write(`${C.red}[stderr] ${text}${C.reset}`);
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
        this.logger.log(signal ? `claude stopped (${signal})` : `claude exited with code ${exitCode} in ${elapsedSec}s`);
        resolve({ exitCode, elapsedMs });
      });

      proc.on('error', (err) => {
        this.currentProc = null;
        this.logger.error(`Failed to start claude: ${err.message}`);
        logStream.end();
        reject(err);
      });
    });
  }

  abort(): void {
    if (this.currentProc) {
      this.logger.log('Aborting claude process...');
      this.currentProc.kill('SIGTERM');
    } else {
      this.logger.warn('abort() called but no process is running');
    }
  }

  /**
   * 実行中の claude プロセスの stdin へテキストを送る。
   * UI でユーザーが入力した文字列をそのまま渡してください（末尾改行は自動付与）。
   */
  sendInput(text: string): void {
    if (!this.currentProc) {
      this.logger.warn('sendInput() called but no process is running');
      return;
    }
    if (!this.currentProc.stdin) {
      this.logger.warn('sendInput() called but stdin is not available');
      return;
    }
    const payload = text.endsWith('\n') ? text : text + '\n';
    this.logger.log(`sendInput: ${JSON.stringify(payload)}`);
    this.currentProc.stdin.write(payload, 'utf8');
  }

  // ---------------------------------------------------------------------------
  // Private – git
  // ---------------------------------------------------------------------------

  /**
   * 指定ブランチへ checkout する。存在しなければ新規作成。
   * baseBranch が指定された場合、新規作成時にそのブランチを派生元にする。
   * @returns ログ表示用の文字列（ANSI 付き）
   */
  private gitCheckout(branch: string, cwd: string, baseBranch?: string): string {
    this.logger.log(`git checkout ${branch} (cwd=${cwd}, base=${baseBranch ?? 'HEAD'})`);

    // まず既存ブランチへ切り替えを試みる
    const checkout = spawnSync('git', ['checkout', branch], {
      cwd,
      encoding: 'utf8',
    });

    if (checkout.status === 0) {
      const msg = `${C.green}✔ git checkout ${branch}${C.reset}\n`;
      this.logger.log(`git checkout ${branch}: ok`);
      return msg;
    }

    // ブランチが存在しなければ新規作成
    // baseBranch が指定されていればそこから派生、なければ現在の HEAD から
    const createArgs = baseBranch
      ? ['checkout', '-b', branch, baseBranch]
      : ['checkout', '-b', branch];
    const create = spawnSync('git', createArgs, { cwd, encoding: 'utf8' });

    if (create.status === 0) {
      const suffix = baseBranch ? ` (from ${baseBranch})` : '';
      const msg = `${C.green}✔ git checkout -b ${branch}${suffix}${C.reset}\n`;
      this.logger.log(`git checkout -b ${branch}${suffix}: ok`);
      return msg;
    }

    // 失敗
    const errMsg = (create.stderr ?? checkout.stderr ?? '').trim();
    const msg = `${C.red}✘ git checkout failed: ${errMsg}${C.reset}\n`;
    this.logger.error(`git checkout failed: ${errMsg}`);
    return msg;
  }

  /**
   * 指定ブランチ用の git worktree を作成し、worktree のパスを返す。
   * worktree パスは `<parent>/<basename>-wt-<sanitized-branch>` 。
   * baseBranch が指定された場合、新規ブランチ作成時にその派生元として使う。
   * 既に存在する worktree は再利用する。
   */
  private gitWorktree(branch: string, cwd: string, baseBranch?: string): { worktreePath: string; log: string } {
    // ブランチ名をパスに使える文字列へ変換（/ → - など）
    const safeBranch = branch.replace(/[^a-zA-Z0-9._-]/g, '-');
    const worktreePath = path.join(
      path.dirname(cwd),
      `${path.basename(cwd)}-wt-${safeBranch}`,
    );

    this.logger.log(`git worktree (branch=${branch}, path=${worktreePath}, base=${baseBranch ?? 'HEAD'})`);

    // worktree がすでに存在する場合は再利用
    if (fs.existsSync(path.join(worktreePath, '.git'))) {
      const msg =
        `${C.yellow}⚠ worktree already exists, reusing: ${worktreePath}${C.reset}\n`;
      this.logger.log(`worktree reused: ${worktreePath}`);
      return { worktreePath, log: msg };
    }

    // 既存ブランチへの worktree 追加を試みる
    const add = spawnSync('git', ['worktree', 'add', worktreePath, branch], {
      cwd,
      encoding: 'utf8',
    });
    if (add.status === 0) {
      const msg =
        `${C.green}✔ git worktree add ${worktreePath} ${branch}${C.reset}\n`;
      this.logger.log(`git worktree add: ok`);
      return { worktreePath, log: msg };
    }

    // ブランチが存在しなければ新規作成
    // baseBranch が指定されていればそこから派生、なければ現在の HEAD から
    const createArgs = baseBranch
      ? ['worktree', 'add', '-b', branch, worktreePath, baseBranch]
      : ['worktree', 'add', '-b', branch, worktreePath];
    const create = spawnSync('git', createArgs, { cwd, encoding: 'utf8' });
    if (create.status === 0) {
      const suffix = baseBranch ? ` (from ${baseBranch})` : '';
      const msg =
        `${C.green}✔ git worktree add -b ${branch} ${worktreePath}${suffix}${C.reset}\n`;
      this.logger.log(`git worktree add -b: ok${suffix}`);
      return { worktreePath, log: msg };
    }

    // 失敗時はオリジナルの cwd へフォールバック
    const errMsg = (create.stderr ?? add.stderr ?? '').trim();
    const msg =
      `${C.red}✘ git worktree failed: ${errMsg}  → fallback to original cwd${C.reset}\n`;
    this.logger.error(`git worktree failed: ${errMsg}`);
    return { worktreePath: cwd, log: msg };
  }

  // ---------------------------------------------------------------------------
  // Private – stream-json パーサー
  // ---------------------------------------------------------------------------

  /** チャンクを行単位に分割してパース */
  private processChunk(
    chunk: string,
    out: fs.WriteStream,
    onFormatted?: (text: string) => void,
  ): void {
    this.lineBuffer += chunk;
    const lines = this.lineBuffer.split('\n');
    this.lineBuffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        this.formatEvent(JSON.parse(line), out, onFormatted);
      } catch {
        // JSON でなければ無視
      }
    }
  }

  /** ANSI エスケープシーケンスを除去する */
  private stripAnsi(s: string): string {
    return s.replace(/\[[0-9;]*m/g, '');
  }

  /** 1 イベントを人間が読める形式に変換して書き込む */
  private formatEvent(
    ev: Record<string, unknown>,
    out: fs.WriteStream,
    onFormatted?: (text: string) => void,
  ): void {
    // ログファイルへ ANSI 付きで書き込み、UI へは ANSI 除去して通知
    const write = (ansiText: string) => {
      out.write(ansiText);
      onFormatted?.(this.stripAnsi(ansiText));
    };

    switch (ev.type) {
      // ── 読む必要のないノイズ ──────────────────────────────────────────
      case 'system':
      case 'rate_limit_event':
        return;

      // ── Claude のメッセージ ───────────────────────────────────────────
      case 'assistant': {
        const msg = ev.message as Record<string, unknown> | undefined;
        if (!msg) return;
        const msgId = msg.id as string;
        const content = msg.content as Array<Record<string, unknown>>;
        if (!Array.isArray(content)) return;

        if (!this.seenBlocks.has(msgId)) this.seenBlocks.set(msgId, new Map());
        const seen = this.seenBlocks.get(msgId)!;

        for (const block of content) {
          switch (block.type) {
            // thinking は省略（ノイズが多い）
            case 'thinking':
              break;

            // テキスト応答：ストリーミング差分だけ書く
            case 'text': {
              const text = block.text as string ?? '';
              const prev = seen.get('text') ?? 0;
              const delta = text.slice(prev);
              if (delta) write(delta);
              seen.set('text', text.length);
              break;
            }

            // ツール呼び出し：初回のみ表示
            case 'tool_use': {
              const key = `tool_${block.id as string}`;
              if (!seen.has(key)) {
                const summary = this.summarizeInput(
                  block.name as string,
                  block.input as Record<string, unknown>,
                );
                write(
                  `\n${C.cyan}${C.bold}⚡ ${block.name as string}${C.reset}\n` +
                  (summary ? `${C.dim}   ${summary}${C.reset}\n` : ''),
                );
                seen.set(key, 1);
              }
              break;
            }
          }
        }
        break;
      }

      // ── ツール実行結果 ────────────────────────────────────────────────
      case 'user': {
        const msg = ev.message as Record<string, unknown> | undefined;
        if (!msg) return;
        const content = msg.content as Array<Record<string, unknown>>;
        if (!Array.isArray(content)) return;

        for (const block of content) {
          if (block.type !== 'tool_result') continue;
          let text = '';
          if (typeof block.content === 'string') {
            text = block.content;
          } else if (Array.isArray(block.content)) {
            text = (block.content as Array<Record<string, unknown>>)
              .map(c => c.text ?? '').join('');
          }
          // 先頭 10 行だけ表示
          const lines = text.split('\n');
          const preview = lines.slice(0, 10).join('\n');
          const omitted = lines.length > 10 ? `\n   … +${lines.length - 10} lines` : '';
          write(`${C.dim}${preview}${omitted}${C.reset}\n\n`);
        }
        break;
      }

      // ── 最終結果 ──────────────────────────────────────────────────────
      case 'result': {
        const ok = (ev.subtype as string) === 'success';
        write(
          ok
            ? `\n${C.green}${C.bold}✅ 完了${C.reset}\n`
            : `\n${C.red}${C.bold}❌ ${(ev.error as string) ?? 'Error'}${C.reset}\n`,
        );
        break;
      }
    }
  }

  /** ツール名に応じた入力サマリー文字列を返す */
  private summarizeInput(name: string, input: Record<string, unknown>): string {
    if (!input) return '';
    switch (name) {
      case 'Bash':
        return `$ ${String(input.command ?? '').split('\n')[0].slice(0, 100)}`;
      case 'Read':
        return String(input.file_path ?? '');
      case 'Write':
        return `${String(input.file_path ?? '')}  (${String(input.content ?? '').length} chars)`;
      case 'Edit':
        return String(input.file_path ?? '');
      case 'Grep':
        return `"${String(input.pattern ?? '')}"  path: ${String(input.path ?? '.')}`;
      case 'Glob':
        return String(input.pattern ?? '');
      case 'WebFetch':
        return String(input.url ?? '').slice(0, 100);
      case 'WebSearch':
        return String(input.query ?? '');
      default: {
        return Object.keys(input)
          .slice(0, 2)
          .map(k => `${k}: ${JSON.stringify(input[k]).slice(0, 50)}`)
          .join('  ');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private – Terminal ウィンドウ
  // ---------------------------------------------------------------------------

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
        this.logger.log(`Claude output → Terminal (${logFile})`);
      }
    });
  }
}
