import { Controller, Get } from '@nestjs/common';
import { execFileSync } from 'child_process';
import { which } from '../executor/which';

/** ghq 管理下の 1 リポジトリ */
export interface RepoEntry {
  /** 絶対パス（cwd にそのまま使える） */
  full: string;
  /** ghq root からの相対表示名（例: github.com/owner/repo） */
  rel: string;
}

/** GET /directories のレスポンス */
export interface DirectoriesResponse {
  /** ghq が利用可能で一覧取得に成功したか */
  available: boolean;
  /** ghq root の絶対パス */
  root: string;
  /** リポジトリ一覧 */
  repos: RepoEntry[];
}

/**
 * Plugin UI の作業ディレクトリ検索用に、ghq 管理下のリポジトリ一覧を返す。
 * シェルの `gg`（ghq list | peco）相当をブラウザ側で再現するためのソース。
 */
@Controller('directories')
export class DirectoriesController {
  @Get()
  list(): DirectoriesResponse {
    const ghq = which('ghq');

    try {
      const root = execFileSync(ghq, ['root'], { encoding: 'utf8' }).trim();
      const out = execFileSync(ghq, ['list', '--full-path'], {
        encoding: 'utf8',
      });

      const prefix = root.endsWith('/') ? root : `${root}/`;
      const repos: RepoEntry[] = out
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((full) => ({
          full,
          rel: full.startsWith(prefix) ? full.slice(prefix.length) : full,
        }));

      return { available: true, root, repos };
    } catch {
      // ghq 未インストール / 実行失敗時は手入力フォールバック
      return { available: false, root: '', repos: [] };
    }
  }
}
