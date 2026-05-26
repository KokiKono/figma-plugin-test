import type { Settings } from '../types';

interface SettingsPanelProps {
  settings: Settings;
  onChange: (next: Settings) => void;
}

export function SettingsPanel({ settings, onChange }: SettingsPanelProps) {
  return (
    <div className="settings-panel">
      {/* ── Git モード ─────────────────────────────────────── */}
      <div className="settings-row">
        <div className="settings-row-label">
          <span className="settings-key">Git モード</span>
          <span className="settings-desc">
            {settings.gitMode === 'checkout'
              ? '指定ブランチへ checkout してから実行'
              : '新しい worktree を作成し、分離環境で実行'}
          </span>
        </div>
        <div className="settings-toggle-group">
          <button
            className={`settings-toggle ${settings.gitMode === 'checkout' ? 'active' : ''}`}
            onClick={() => onChange({ ...settings, gitMode: 'checkout' })}
            title="git checkout <branch>"
          >
            checkout
          </button>
          <button
            className={`settings-toggle ${settings.gitMode === 'worktree' ? 'active' : ''}`}
            onClick={() => onChange({ ...settings, gitMode: 'worktree' })}
            title="git worktree add -b <branch> <path>"
          >
            worktree
          </button>
        </div>
      </div>
    </div>
  );
}
