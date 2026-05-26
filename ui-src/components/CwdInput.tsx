interface CwdInputProps {
  value: string;
  onChange: (v: string) => void;
  isInvalid: boolean;
}

export function CwdInput({ value, onChange, isInvalid }: CwdInputProps) {
  return (
    <div className="cwd-section">
      <label className="section-label" htmlFor="input-cwd">
        作業ディレクトリ（claude 実行場所）
      </label>
      <input
        id="input-cwd"
        className={`cwd-input${isInvalid ? ' invalid' : ''}`}
        type="text"
        value={value}
        placeholder={isInvalid ? '⚠ 作業ディレクトリを入力してください' : '/Users/yourname/your-project'}
        spellCheck={false}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );
}
