import type { NodeInfo } from '../types';

interface HeaderProps {
  nodeInfo: NodeInfo | null;
  settingsOpen: boolean;
  onSettingsToggle: () => void;
}

export function Header({ nodeInfo, settingsOpen, onSettingsToggle }: HeaderProps) {
  return (
    <div className="header">
      <div className="header-row">
        {nodeInfo ? (
          <div className="node-info">
            <span className="node-type-badge">{nodeInfo.nodeType}</span>
            <span className="node-name">{nodeInfo.nodeName}</span>
          </div>
        ) : (
          <p className="placeholder-text">Figma Dev Mode でノードを選択してください</p>
        )}
        <button
          className={`btn-settings ${settingsOpen ? 'active' : ''}`}
          onClick={onSettingsToggle}
          title="設定"
          aria-label="設定パネルを開閉"
        >
          ⚙
        </button>
      </div>
    </div>
  );
}
