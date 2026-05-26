import { useState, useEffect, useCallback } from 'react';
import type { ViewMode } from './types';
import { usePluginMessages } from './hooks/usePluginMessages';
import { useWebSocket } from './hooks/useWebSocket';
import { Header } from './components/Header';
import { CwdInput } from './components/CwdInput';
import { BranchInput } from './components/BranchInput';
import { ImageList } from './components/ImageList';
import { PlanSection } from './components/PlanSection';
import { ActionRow } from './components/ActionRow';
import { OutputSection } from './components/OutputSection';
import { StdinSection } from './components/StdinSection';

const INITIAL_PLAN_TEXT = 'ノードを選択して「プランを生成」を押してください';

export default function App() {
  // ── フックから状態を取得 ───────────────────────────────────────────────
  const {
    selectedNodeInfo,
    currentPlan,
    cwd,
    branch,
    setCwd,
    setBranch,
  } = usePluginMessages();

  const {
    status,
    statusText,
    claudeLog,
    rawLog,
    timerDisplay,
    timerClassName,
    isRunning,
    connectAndImplement,
    stopExecution,
    sendStdinInput,
    clearLogs,
  } = useWebSocket();

  // ── ローカル状態 ──────────────────────────────────────────────────────
  const [cwdIsInvalid, setCwdIsInvalid] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('claude');
  const [planText, setPlanText] = useState(INITIAL_PLAN_TEXT);
  const [isGenerating, setIsGenerating] = useState(false);

  // ── currentPlan が届いたら planText を同期 ──────────────────────────
  useEffect(() => {
    if (currentPlan) {
      setPlanText(currentPlan.plan);
      setIsGenerating(false);
    }
  }, [currentPlan]);

  // ノード選択が変わったらプランテキストをリセット
  useEffect(() => {
    if (!currentPlan) {
      setPlanText(INITIAL_PLAN_TEXT);
    }
  }, [currentPlan]);

  // ── 派生値 ────────────────────────────────────────────────────────────
  const canGenerate = !!selectedNodeInfo && !isRunning && !isGenerating;
  const canImplement = !!currentPlan && !isRunning;
  const planIsEmpty = !currentPlan && !isGenerating;
  const planIsEditable = !!currentPlan && !isGenerating;

  // ── イベントハンドラ ──────────────────────────────────────────────────

  const handleCwdChange = useCallback((v: string) => {
    setCwdIsInvalid(false);
    setCwd(v.trim());
  }, [setCwd]);

  const handleBranchChange = useCallback((v: string) => {
    setBranch(v.trim());
  }, [setBranch]);

  const handleGenerate = useCallback(() => {
    if (!selectedNodeInfo) return;
    setIsGenerating(true);
    setPlanText('生成中...');
    parent.postMessage({ pluginMessage: { type: 'GENERATE_PLAN' } }, '*');
  }, [selectedNodeInfo]);

  const handleImplement = useCallback(() => {
    if (!currentPlan) return;
    const trimmedCwd = cwd.trim();
    if (!trimmedCwd) {
      setCwdIsInvalid(true);
      return;
    }
    // planText はユーザーが編集している可能性があるため、currentPlan ではなく
    // planText を使って実装リクエストを送る
    connectAndImplement(
      { ...currentPlan, plan: planText },
      trimmedCwd,
      branch.trim(),
    );
  }, [currentPlan, cwd, branch, planText, connectAndImplement]);

  // ── レンダリング ──────────────────────────────────────────────────────
  return (
    <>
      <Header nodeInfo={selectedNodeInfo} />

      <CwdInput
        value={cwd}
        onChange={handleCwdChange}
        isInvalid={cwdIsInvalid}
      />

      <BranchInput
        value={branch}
        onChange={handleBranchChange}
      />

      <ImageList images={currentPlan?.images ?? []} />

      <PlanSection
        value={planText}
        isEditable={planIsEditable}
        isEmpty={planIsEmpty}
        onChange={setPlanText}
      />

      <ActionRow
        canGenerate={canGenerate}
        canImplement={canImplement}
        onGenerate={handleGenerate}
        onImplement={handleImplement}
      />

      <OutputSection
        status={status}
        statusText={statusText}
        timerDisplay={timerDisplay}
        timerClassName={timerClassName}
        claudeLog={claudeLog}
        rawLog={rawLog}
        viewMode={viewMode}
        onViewChange={setViewMode}
        onClear={clearLogs}
        onStop={stopExecution}
      />

      <StdinSection
        isVisible={isRunning}
        onSend={sendStdinInput}
      />
    </>
  );
}
