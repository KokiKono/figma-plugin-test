interface ActionRowProps {
  canGenerate: boolean;
  canImplement: boolean;
  onGenerate: () => void;
  onImplement: () => void;
}

export function ActionRow({ canGenerate, canImplement, onGenerate, onImplement }: ActionRowProps) {
  return (
    <div className="action-row">
      <button
        className="btn btn-generate"
        disabled={!canGenerate}
        onClick={onGenerate}
      >
        📋 プランを生成
      </button>
      <button
        className="btn btn-implement"
        disabled={!canImplement}
        onClick={onImplement}
      >
        🚀 この plan でローカル実装
      </button>
    </div>
  );
}
