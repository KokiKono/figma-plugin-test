import { useMemo, useRef, useState } from 'react';
import { useDirectories, type RepoEntry } from '../hooks/useDirectories';

interface CwdInputProps {
  value: string;
  onChange: (v: string) => void;
  isInvalid: boolean;
}

const MAX_SUGGESTIONS = 50;

/**
 * peco 風の絞り込み: クエリを空白で分割し、各トークンが
 * rel / full のどちらかに部分一致（大文字小文字無視）する AND 条件。
 * クエリが空なら全件（上限まで）。
 */
function filterRepos(repos: RepoEntry[], query: string): RepoEntry[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matched =
    tokens.length === 0
      ? repos
      : repos.filter((r) => {
          const hay = `${r.rel}\n${r.full}`.toLowerCase();
          return tokens.every((t) => hay.includes(t));
        });
  return matched.slice(0, MAX_SUGGESTIONS);
}

export function CwdInput({ value, onChange, isInvalid }: CwdInputProps) {
  const { repos, available, loading, error, ensureLoaded } = useDirectories();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const blurTimer = useRef<number | null>(null);

  // ドロップダウンを開いている間は value をクエリとして絞り込む
  const suggestions = useMemo(
    () => (available ? filterRepos(repos, value) : []),
    [repos, value, available],
  );

  const showDropdown = open && available && suggestions.length > 0;

  const handleFocus = () => {
    ensureLoaded();
    setOpen(true);
    setHighlight(0);
  };

  // 候補クリックの mousedown を拾うため blur は遅延して閉じる
  const handleBlur = () => {
    blurTimer.current = window.setTimeout(() => setOpen(false), 120);
  };

  const selectRepo = (repo: RepoEntry) => {
    if (blurTimer.current !== null) {
      clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
    onChange(repo.full);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown) {
      if (e.key === 'ArrowDown') {
        setOpen(true);
        ensureLoaded();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      const repo = suggestions[highlight];
      if (repo) {
        e.preventDefault();
        selectRepo(repo);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="cwd-section">
      <label className="section-label" htmlFor="input-cwd">
        作業ディレクトリ（claude 実行場所）
      </label>
      <div className="cwd-combobox">
        <input
          id="input-cwd"
          className={`cwd-input${isInvalid ? ' invalid' : ''}`}
          type="text"
          value={value}
          placeholder={
            isInvalid ? '⚠ 作業ディレクトリを入力してください' : '/Users/yourname/your-project'
          }
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="cwd-suggestions"
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setHighlight(0);
          }}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
        {showDropdown && (
          <ul className="cwd-suggestions" id="cwd-suggestions" role="listbox">
            {suggestions.map((repo, i) => (
              <li
                key={repo.full}
                role="option"
                aria-selected={i === highlight}
                className={`cwd-suggestion${i === highlight ? ' highlight' : ''}`}
                onMouseEnter={() => setHighlight(i)}
                onMouseDown={(e) => {
                  // input の blur より先に発火させて選択を確定
                  e.preventDefault();
                  selectRepo(repo);
                }}
              >
                {repo.rel}
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && !available && (error || loading) && (
        <p className="cwd-hint">{loading ? '一覧を取得中...' : error}</p>
      )}
    </div>
  );
}
