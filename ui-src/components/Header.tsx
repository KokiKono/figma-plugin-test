import type { NodeInfo } from '../types';

interface HeaderProps {
  nodeInfo: NodeInfo | null;
}

export function Header({ nodeInfo }: HeaderProps) {
  return (
    <div className="header">
      {nodeInfo ? (
        <div className="node-info">
          <span className="node-type-badge">{nodeInfo.nodeType}</span>
          <span className="node-name">{nodeInfo.nodeName}</span>
        </div>
      ) : (
        <p className="placeholder-text">Figma Dev Mode でノードを選択してください</p>
      )}
    </div>
  );
}
