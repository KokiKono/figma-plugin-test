import { useCallback, useEffect, useState } from 'react';

const DIRECTORIES_URL = 'http://localhost:3000/directories';

/** ghq 管理下の 1 リポジトリ（server: DirectoriesResponse と対応） */
export interface RepoEntry {
  /** 絶対パス（cwd にそのまま使える） */
  full: string;
  /** ghq root からの相対表示名（例: github.com/owner/repo） */
  rel: string;
}

export interface UseDirectoriesReturn {
  repos: RepoEntry[];
  /** ghq が利用可能だったか（false なら手入力フォールバック） */
  available: boolean;
  loading: boolean;
  /** サーバー未起動・取得失敗時のメッセージ（成功時は null） */
  error: string | null;
  /** 一覧を取得する（未取得 or 失敗時のみ実フェッチ。複数回呼んでも安全） */
  ensureLoaded: () => void;
}

/**
 * NestJS サーバーから ghq リポジトリ一覧を取得するフック。
 * 初回マウント時に取得を試み、失敗してもドロップダウンを開いた時に再試行できる。
 */
export function useDirectories(): UseDirectoriesReturn {
  const [repos, setRepos] = useState<RepoEntry[]>([]);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const fetchDirectories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(DIRECTORIES_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        available: boolean;
        root: string;
        repos: RepoEntry[];
      };
      setRepos(data.repos ?? []);
      setAvailable(!!data.available);
      setLoaded(true);
      if (!data.available) {
        setError('ghq が見つかりませんでした（手入力できます）');
      }
    } catch {
      setRepos([]);
      setAvailable(false);
      setError('サーバーに接続できません（bun run server:dev を確認）');
    } finally {
      setLoading(false);
    }
  }, []);

  // 失敗時・未取得時のみ実フェッチする冪等ラッパー
  const ensureLoaded = useCallback(() => {
    if (loading) return;
    if (loaded && available) return;
    void fetchDirectories();
  }, [loading, loaded, available, fetchDirectories]);

  useEffect(() => {
    void fetchDirectories();
  }, [fetchDirectories]);

  return { repos, available, loading, error, ensureLoaded };
}
