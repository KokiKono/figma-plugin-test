interface ActionRowProps {
  canGenerate: boolean;
  canImplement: boolean;
  canPreview: boolean;
  onGenerate: () => void;
  onImplement: () => void;
  onPreview: () => void;
}

export function ActionRow({
  canGenerate,
  canImplement,
  canPreview,
  onGenerate,
  onImplement,
  onPreview,
}: ActionRowProps) {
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
        className="btn btn-preview"
        disabled={!canPreview}
        onClick={onPreview}
        title="customHtmlMain の生成結果をブラウザで確認"
      >
        🔍 HTML化の確認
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
