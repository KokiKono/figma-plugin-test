import { useEffect, useRef } from 'react';
import type { StatusState, ViewMode } from '../types';

interface OutputSectionProps {
  status: StatusState;
  statusText: string;
  timerDisplay: string;
  timerClassName: string;
  claudeLog: string;
  rawLog: string;
  viewMode: ViewMode;
  onViewChange: (mode: ViewMode) => void;
  onClear: () => void;
  onStop: () => void;
}

export function OutputSection({
  status,
  statusText,
  timerDisplay,
  timerClassName,
  claudeLog,
  rawLog,
  viewMode,
  onViewChange,
  onClear,
  onStop,
}: OutputSectionProps) {
  const claudeLogRef = useRef<HTMLPreElement>(null);
  const rawLogRef = useRef<HTMLPreElement>(null);

  // ログ追加時に自動スクロール
  useEffect(() => {
    if (claudeLogRef.current) {
      claudeLogRef.current.scrollTop = claudeLogRef.current.scrollHeight;
    }
  }, [claudeLog]);

  useEffect(() => {
    if (rawLogRef.current) {
      rawLogRef.current.scrollTop = rawLogRef.current.scrollHeight;
    }
  }, [rawLog]);

  return (
    <div className="output-section">
      {/* ヘッダー行 */}
      <div className="output-header">
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div className={`status-dot${status ? ' ' + status : ''}`} />
          <span className="status-text">{statusText}</span>
          {timerDisplay && (
            <span className={timerClassName}>{timerDisplay}</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {status === 'running' && (
            <button className="btn-stop" onClick={onStop}>
              ⏹ 中断
            </button>
          )}
          <button
            className={`btn-view${viewMode === 'claude' ? ' active' : ''}`}
            onClick={() => onViewChange('claude')}
          >
            CLAUDE
          </button>
          <button
            className={`btn-view${viewMode === 'dbg' ? ' active' : ''}`}
            onClick={() => onViewChange('dbg')}
          >
            DBG
          </button>
          <button className="btn-clear" onClick={onClear}>
            クリア
          </button>
        </div>
      </div>

      {/* CLAUDE ビュー */}
      <pre
        ref={claudeLogRef}
        className="output-log"
        style={{ display: viewMode === 'claude' ? '' : 'none' }}
      >
        {claudeLog}
      </pre>

      {/* DBG ビュー */}
      <pre
        ref={rawLogRef}
        className="output-log"
        style={{ display: viewMode === 'dbg' ? '' : 'none' }}
      >
        {rawLog}
      </pre>
    </div>
  );
}
