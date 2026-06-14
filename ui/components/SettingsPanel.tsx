import { useState, useRef, useEffect } from 'react';
import type { Settings } from '../types';

interface SettingsPanelProps {
  settings: Settings;
  onChange: (next: Settings) => void;
}

export function SettingsPanel({ settings, onChange }: SettingsPanelProps) {
  const [customBaseOpen, setCustomBaseOpen] = useState(settings.baseBranch !== '');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (customBaseOpen) {
      inputRef.current?.focus();
    }
  }, [customBaseOpen]);

  const handleDefaultBaseClick = () => {
    setCustomBaseOpen(false);
    onChange({ ...settings, baseBranch: '' });
  };

  const handleCustomBaseClick = () => {
    setCustomBaseOpen(true);
  };

  const isTakt = settings.executor === 'takt';

  return (
    <div className="settings-panel">
      {/* ── エグゼキュータ ──────────────────────────────────── */}
      <div className="settings-row">
        <div className="settings-row-label">
          <span className="settings-key">エグゼキュータ</span>
          <span className="settings-desc">
            {isTakt
              ? 'takt --pipeline でワークフロー実行（git 管理も takt が担当）'
              : 'claude CLI を直接起動'}
          </span>
        </div>
        <div className="settings-toggle-group">
          <button
            className={`settings-toggle ${!isTakt ? 'active' : ''}`}
            onClick={() => onChange({ ...settings, executor: 'claude' })}
          >
            claude
          </button>
          <button
            className={`settings-toggle ${isTakt ? 'active' : ''}`}
            onClick={() => onChange({ ...settings, executor: 'takt' })}
          >
            takt
          </button>
        </div>
      </div>

      {isTakt ? (
        <>
          {/* ── takt: Workflow ────────────────────────────── */}
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-key">Workflow</span>
              <span className="settings-desc">takt -w {settings.taktWorkflow || 'default'}</span>
            </div>
            <input
              className="settings-base-input"
              type="text"
              value={settings.taktWorkflow}
              onChange={e => onChange({ ...settings, taktWorkflow: e.target.value })}
              placeholder="default"
              spellCheck={false}
            />
          </div>

          {/* ── takt: Provider ───────────────────────────── */}
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-key">Provider</span>
              <span className="settings-desc">takt --provider {settings.taktProvider || 'claude-sdk'}</span>
            </div>
            <input
              className="settings-base-input"
              type="text"
              value={settings.taktProvider}
              onChange={e => onChange({ ...settings, taktProvider: e.target.value })}
              placeholder="claude-sdk"
              spellCheck={false}
            />
          </div>
        </>
      ) : (
        <>
          {/* ── claude: Git モード ───────────────────────── */}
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

          {/* ── claude: ベースブランチ ───────────────────── */}
          <div className="settings-row settings-row--col">
            <div className="settings-row settings-row--no-border">
              <div className="settings-row-label">
                <span className="settings-key">ベースブランチ</span>
                <span className="settings-desc">
                  {customBaseOpen
                    ? `新規ブランチの派生元: ${settings.baseBranch || '（未入力）'}`
                    : '新規ブランチは現在の HEAD から作成'}
                </span>
              </div>
              <div className="settings-toggle-group">
                <button
                  className={`settings-toggle ${!customBaseOpen ? 'active' : ''}`}
                  onClick={handleDefaultBaseClick}
                  title="現在の HEAD をベースに新規ブランチを作成"
                >
                  デフォルト
                </button>
                <button
                  className={`settings-toggle ${customBaseOpen ? 'active' : ''}`}
                  onClick={handleCustomBaseClick}
                  title="指定したブランチをベースに新規ブランチを作成"
                >
                  指定
                </button>
              </div>
            </div>
            {customBaseOpen && (
              <input
                ref={inputRef}
                className="settings-base-input"
                type="text"
                value={settings.baseBranch}
                onChange={e => onChange({ ...settings, baseBranch: e.target.value })}
                placeholder="main / develop / ..."
                spellCheck={false}
              />
            )}
          </div>
        </>
      )}

      {/* ── スクリーンショット（常に表示）─────────────────── */}
      <div className="settings-row">
        <div className="settings-row-label">
          <span className="settings-key">スクリーンショット</span>
          <span className="settings-desc">
            {settings.sendScreenshot
              ? 'ノード全体の PNG をエージェントへ渡してレイアウト精度向上'
              : 'スクリーンショットなし（プランテキストのみ）'}
          </span>
        </div>
        <div className="settings-toggle-group">
          <button
            className={`settings-toggle ${settings.sendScreenshot ? 'active' : ''}`}
            onClick={() => onChange({ ...settings, sendScreenshot: true })}
            title="選択ノード全体の PNG を渡す"
          >
            送る
          </button>
          <button
            className={`settings-toggle ${!settings.sendScreenshot ? 'active' : ''}`}
            onClick={() => onChange({ ...settings, sendScreenshot: false })}
            title="スクリーンショットなしで実装"
          >
            送らない
          </button>
        </div>
      </div>
    </div>
  );
}
