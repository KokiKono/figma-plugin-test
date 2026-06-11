import { useState, useRef, useCallback } from 'react';
import type { ServerMessage } from '../types';
import type { PlanState, Settings, StatusState } from '../types';
import { useTimer } from './useTimer';

const WS_URL = 'ws://localhost:38756';

export interface UseWebSocketReturn {
  status: StatusState;
  statusText: string;
  claudeLog: string;
  rawLog: string;
  timerDisplay: string;
  timerClassName: string;
  isRunning: boolean;
  connectAndImplement: (plan: PlanState, cwd: string, branch: string, settings: Settings) => void;
  stopExecution: () => void;
  sendStdinInput: (text: string) => void;
  clearLogs: () => void;
}

function statusToText(status: StatusState): string {
  switch (status) {
    case 'connecting': return 'サーバーに接続中...';
    case 'running':    return '実行中...';
    case 'done':       return '完了';
    case 'error':      return 'エラー';
    default:           return '待機中';
  }
}

export function useWebSocket(): UseWebSocketReturn {
  const [status, setStatus] = useState<StatusState>('');
  const [statusText, setStatusText] = useState('待機中');
  const [claudeLog, setClaudeLog] = useState('');
  const [rawLog, setRawLog] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const timer = useTimer();

  const setStatusFull = useCallback((s: StatusState, customText?: string) => {
    setStatus(s);
    setStatusText(customText ?? statusToText(s));
  }, []);

  const appendRaw = useCallback((chunk: string) => {
    setRawLog(prev => prev + chunk);
  }, []);

  const appendClaude = useCallback((chunk: string) => {
    setClaudeLog(prev => prev + chunk);
  }, []);

  const clearLogs = useCallback(() => {
    setClaudeLog('');
    setRawLog('');
    setStatusFull('', '待機中');
    timer.clear();
  }, [setStatusFull, timer]);

  const connectAndImplement = useCallback(
    (plan: PlanState, cwd: string, branch: string, settings: Settings) => {
      // 既存接続を閉じる
      if (wsRef.current && wsRef.current.readyState < 2) {
        wsRef.current.close();
      }

      clearLogs();
      setStatusFull('connecting');

      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        setStatusFull('running');
        timer.start();
        appendRaw('[connected] WebSocket 接続確立\n');
        appendRaw(`[cwd] ${cwd}\n`);

        const images =
          plan.images && plan.images.length > 0 ? plan.images : undefined;
        const screenshot =
          settings.sendScreenshot && plan.screenshot ? plan.screenshot : undefined;

        const req = {
          type: 'implement',
          plan: plan.plan,
          nodeId: plan.nodeId,
          nodeName: plan.nodeName,
          nodeType: plan.nodeType,
          cwd,
          branch: branch || undefined,
          fileKey: plan.fileKey || undefined,
          images,
          screenshot,
          executor: settings.executor,
          ...(settings.executor === 'takt'
            ? {
                taktWorkflow: settings.taktWorkflow || 'default',
                taktProvider: settings.taktProvider || 'claude-sdk',
              }
            : {
                gitMode: settings.gitMode,
                baseBranch: settings.baseBranch || undefined,
              }),
        };
        // NestJS @SubscribeMessage は { event, data } 形式を期待する
        ws.send(JSON.stringify({ event: 'implement', data: req }));
      });

      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(event.data) as ServerMessage;

        if (msg.type === 'connected') {
          // open イベントで処理済みのため何もしない
        } else if (msg.type === 'claude_log') {
          appendClaude(msg.chunk);
        } else if (msg.type === 'output') {
          appendRaw(msg.chunk);
        } else if (msg.type === 'stopped') {
          timer.stop();
          setStatus(prev => {
            void prev;
            return 'error';
          });
          setStatusText('中断しました');
          appendRaw('\n[stopped] claude プロセスを中断しました\n');
          ws.close();
          // code.ts へ通知
          parent.postMessage(
            { pluginMessage: { type: 'IMPLEMENT_ERROR', error: 'stopped' } },
            '*',
          );
        } else if (msg.type === 'done') {
          const ok = msg.exitCode === 0;
          timer.stop(msg.elapsedMs);
          setStatusFull(ok ? 'done' : 'error', ok ? `完了 (exit ${msg.exitCode})` : `失敗 (exit ${msg.exitCode})`);
          ws.close();
          parent.postMessage(
            {
              pluginMessage: ok
                ? { type: 'IMPLEMENT_DONE' }
                : { type: 'IMPLEMENT_ERROR', error: `exit ${msg.exitCode}` },
            },
            '*',
          );
        } else if (msg.type === 'error') {
          timer.stop();
          setStatusFull('error', 'エラー');
          appendRaw(`\n[error] ${msg.message}\n`);
          ws.close();
          parent.postMessage(
            { pluginMessage: { type: 'IMPLEMENT_ERROR', error: msg.message } },
            '*',
          );
        }
      });

      ws.addEventListener('error', () => {
        timer.stop();
        setStatusFull('error', '接続エラー');
        appendRaw(
          '[error] WebSocket 接続に失敗しました。サーバーが起動しているか確認してください。\n  → bun run server:dev\n',
        );
        parent.postMessage(
          { pluginMessage: { type: 'IMPLEMENT_ERROR', error: 'WebSocket connection failed' } },
          '*',
        );
      });

      ws.addEventListener('close', (event) => {
        // まだ running 状態なら予期せぬ切断
        setStatus(prev => {
          if (prev === 'running') {
            setStatusText('切断');
            appendRaw(`[closed] 予期せず切断されました (code=${event.code})\n`);
            return 'error';
          }
          return prev;
        });
      });
    },
    [appendClaude, appendRaw, clearLogs, setStatusFull, timer],
  );

  const stopExecution = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event: 'stop', data: {} }));
      setStatusFull('connecting', '中断中...');
    }
  }, [setStatusFull]);

  const sendStdinInput = useCallback((text: string) => {
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({ event: 'user_input', data: { type: 'user_input', text } }),
    );
    appendRaw(`\n[you → claude] ${text}\n`);
  }, [appendRaw]);

  // timerClassName は done/error 終了後に色を変える
  const timerClassName = (() => {
    if (status === 'done') return 'timer-text done';
    if (status === 'error') return 'timer-text error';
    return timer.className;
  })();

  return {
    status,
    statusText,
    claudeLog,
    rawLog,
    timerDisplay: timer.display,
    timerClassName,
    isRunning: status === 'running' || status === 'connecting',
    connectAndImplement,
    stopExecution,
    sendStdinInput,
    clearLogs,
  };
}
