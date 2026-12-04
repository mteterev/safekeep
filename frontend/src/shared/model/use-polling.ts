import { useEffect, useRef } from 'react';

export function usePolling(interval: number, load: () => Promise<void>, deps: readonly unknown[] = [], options?: { enabled?: boolean; immediate?: boolean }) {
  const { enabled = true, immediate = true } = options ?? {};
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let loading = false;
    const run = async () => {
      if (!active || loading) return;
      loading = true;
      try { await loadRef.current(); }
      catch { /* Экран сам решает, показывать ли ошибку. */ }
      finally { loading = false; }
    };
    if (immediate) void run();
    const timer = setInterval(() => void run(), interval);
    return () => { active = false; clearInterval(timer); };
  }, [interval, enabled, immediate, ...deps]);
}
