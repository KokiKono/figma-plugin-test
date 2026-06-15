import { useState, useEffect, useCallback, useRef } from 'react';
import type { NodeInfo, PlanState } from '../types';
import type { PlanGeneratedMessage } from '../types';

export interface UsePluginMessagesReturn {
  selectedNodeInfo: NodeInfo | null;
  currentFileKey: string;
  currentPlan: PlanState | null;
  cwd: string;
  branch: string;
  setCwd: (v: string) => void;
  setBranch: (v: string) => void;
}

/**
 * code.ts から送られる postMessage を受信し、UI 状態を更新するフック。
 *
 * ⚠️ window.onmessage = ... ではなく addEventListener を使うこと。
 *   Figma ランタイムが window.onmessage を上書きする場合があるため。
 */
export function usePluginMessages(): UsePluginMessagesReturn {
  const [selectedNodeInfo, setSelectedNodeInfo] = useState<NodeInfo | null>(null);
  const [currentFileKey, setCurrentFileKey] = useState('');
  const [currentPlan, setCurrentPlan] = useState<PlanState | null>(null);
  const [cwd, setCwdState] = useState('');
  const [branch, setBranchState] = useState('');
  const branchRef = useRef('');

  // branchRef を常に最新値と同期（stale closure 回避）
  useEffect(() => { branchRef.current = branch; }, [branch]);

  // CWD を更新して code.ts へ永続化依頼
  const setCwd = useCallback((v: string) => {
    setCwdState(v);
    parent.postMessage({ pluginMessage: { type: 'SAVE_CWD', cwd: v } }, '*');
  }, []);

  // branch を更新して code.ts へ永続化依頼
  const setBranch = useCallback((v: string) => {
    setBranchState(v);
    parent.postMessage({ pluginMessage: { type: 'SAVE_BRANCH', branch: v } }, '*');
  }, []);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const raw = event.data;
      const msg = raw?.pluginMessage;
      if (!msg) return;

      // ① ノード選択通知
      if (msg.type === 'NODE_SELECTED') {
        // 選択解除
        if (!msg.nodeId) {
          setSelectedNodeInfo(null);
          setCurrentPlan(null);
          return;
        }
        setCurrentFileKey(msg.fileKey || '');
        setSelectedNodeInfo({
          nodeId: msg.nodeId,
          nodeName: msg.nodeName,
          nodeType: msg.nodeType,
        });
        // 選択が変わったらプランをクリア
        setCurrentPlan(null);
      }

      // ② 作業ディレクトリの初期値
      if (msg.type === 'CWD_LOADED') {
        setCwdState(msg.cwd || '');
      }

      // ③ ブランチ名の初期値
      if (msg.type === 'BRANCH_LOADED') {
        setBranchState(msg.branch || '');
      }

      // ④ プラン生成完了
      if (msg.type === 'PLAN_GENERATED') {
        const m = msg as PlanGeneratedMessage & { fileKey?: string };
        const imgCount = m.images ? m.images.length : 0;
        console.debug('[usePluginMessages] PLAN_GENERATED images=', imgCount);

        setCurrentPlan({
          plan:       m.plan,
          nodeId:     m.nodeId,
          nodeName:   m.nodeName,
          nodeType:   m.nodeType,
          fileKey:    m.fileKey || currentFileKey,
          images:     m.images || [],
          screenshot: m.screenshot,
          html:       m.html,
          css:        m.css,
        });

        // ブランチ候補を自動セット（ユーザーが既に入力している場合は上書きしない）
        if (m.suggestedBranch && !branchRef.current) {
          setBranchState(m.suggestedBranch);
          parent.postMessage(
            { pluginMessage: { type: 'SAVE_BRANCH', branch: m.suggestedBranch } },
            '*',
          );
        }
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFileKey]);

  return {
    selectedNodeInfo,
    currentFileKey,
    currentPlan,
    cwd,
    branch,
    setCwd,
    setBranch,
  };
}
