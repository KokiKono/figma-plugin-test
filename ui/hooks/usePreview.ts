import { useCallback, useState } from 'react';
import type { FigmaImage, PlanState } from '../types';

const PREVIEW_URL = 'http://localhost:3000/preview';

export interface UsePreviewReturn {
  /** 送信中フラグ（ボタンの二重押下防止に使う） */
  saving: boolean;
  /** customHtmlMain 結果をサーバーへ送り、/tmp 保存＋ブラウザ起動を依頼する */
  openPreview: (plan: PlanState) => Promise<void>;
}

/**
 * 「HTML化の確認」ボタン用フック。
 * plan が保持する html/css/images をサーバーへ POST し、
 * サーバー側で自己完結 HTML を /tmp に保存・既定ブラウザで開く。
 */
export function usePreview(): UsePreviewReturn {
  const [saving, setSaving] = useState(false);

  const openPreview = useCallback(async (plan: PlanState) => {
    if (saving) return;
    setSaving(true);
    try {
      const images: FigmaImage[] = plan.images ?? [];
      const res = await fetch(PREVIEW_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: plan.nodeId,
          nodeName: plan.nodeName,
          html: plan.html ?? '',
          css: plan.css ?? '',
          images,
        }),
      });
      const data = (await res.json()) as { ok: boolean; path?: string; error?: string };
      if (!data.ok) {
        alert(`プレビュー保存に失敗しました: ${data.error ?? '不明なエラー'}`);
      }
    } catch {
      alert('サーバーに接続できません（bun run server:dev を確認）');
    } finally {
      setSaving(false);
    }
  }, [saving]);

  return { saving, openPreview };
}
