import { useState, useCallback } from 'react';

interface StdinSectionProps {
  isVisible: boolean;
  onSend: (text: string) => void;
}

export function StdinSection({ isVisible, onSend }: StdinSectionProps) {
  const [inputValue, setInputValue] = useState('');

  const handleSend = useCallback(() => {
    if (!inputValue) return;
    onSend(inputValue);
    setInputValue('');
  }, [inputValue, onSend]);

  if (!isVisible) return null;

  return (
    <div className="stdin-section">
      <div className="stdin-label">↩ Claude への入力（Enter or 送信）</div>
      <div className="stdin-row">
        <input
          className="stdin-input"
          type="text"
          value={inputValue}
          placeholder="y / n / テキストを入力..."
          spellCheck={false}
          autoComplete="off"
          onChange={e => setInputValue(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleSend(); }}
        />
        <button className="btn-stdin-send" onClick={handleSend}>
          送信
        </button>
      </div>
    </div>
  );
}
