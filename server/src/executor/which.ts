import { execSync } from 'child_process';
import { existsSync } from 'fs';

/**
 * PATH から実行ファイルのフルパスを解決する。
 * 環境によって `claude` のパスが異なるため、`which` コマンドで解決する。
 * 見つからない場合はそのままコマンド名を返す（spawn が PATH で解決する）。
 */
export function which(command: string): string {
  // 直接フルパスが渡された場合はそのまま返す
  if (command.startsWith('/') && existsSync(command)) {
    return command;
  }

  // 環境変数で上書き可能 (e.g. CLAUDE_PATH=/usr/local/bin/claude)
  const envKey = `${command.toUpperCase()}_PATH`;
  if (process.env[envKey]) {
    return process.env[envKey] as string;
  }

  try {
    const resolved = execSync(`which ${command}`, { encoding: 'utf8' }).trim();
    if (resolved) return resolved;
  } catch {
    // which が失敗した場合（コマンドが見つからない場合など）は無視
  }

  return command;
}
