import { useState, useRef, useCallback } from 'react';

export interface UseTimerReturn {
  display: string;
  className: string;
  start: () => void;
  stop: (finalMs?: number) => void;
  clear: () => void;
}

/** 経過ミリ秒を "M:SS" 形式にフォーマット（ライブ表示用） */
function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = (totalSec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

/** 経過ミリ秒を "M:SS.x" 形式にフォーマット（最終表示用） */
function formatElapsedFinal(ms: number): string {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = (totalSec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

/**
 * 経過時間タイマー
 * useRef で intervalId / startTime を保持し、stale closure を回避する。
 */
export function useTimer(): UseTimerReturn {
  const [display, setDisplay] = useState('');
  const [className, setClassName] = useState('timer-text');

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number | null>(null);

  const start = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    startTimeRef.current = Date.now();
    setDisplay('0:00');
    setClassName('timer-text');
    intervalRef.current = setInterval(() => {
      if (startTimeRef.current != null) {
        setDisplay(formatElapsed(Date.now() - startTimeRef.current));
      }
    }, 1000);
  }, []);

  const stop = useCallback((finalMs?: number) => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (finalMs != null) {
      setDisplay(formatElapsedFinal(finalMs));
    } else if (startTimeRef.current != null) {
      setDisplay(formatElapsedFinal(Date.now() - startTimeRef.current));
    }
    startTimeRef.current = null;
  }, []);

  const clear = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    startTimeRef.current = null;
    setDisplay('');
    setClassName('timer-text');
  }, []);

  return { display, className, start, stop, clear };
}
