interface BranchInputProps {
  value: string;
  onChange: (v: string) => void;
}

export function BranchInput({ value, onChange }: BranchInputProps) {
  return (
    <div className="cwd-section">
      <label className="section-label" htmlFor="input-branch">
        ブランチ名
      </label>
      <input
        id="input-branch"
        className="cwd-input"
        type="text"
        value={value}
        placeholder="feature/component-name（プラン生成時に自動入力）"
        spellCheck={false}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );
}
