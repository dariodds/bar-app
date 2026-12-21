import { useEffect, useRef, useState } from 'react';

/** Green/red connection indicator, driven by /api/health every 3 seconds. */
export function useServerStatus(): boolean | null {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!stop) setOnline(res.ok);
      } catch {
        if (!stop) setOnline(false);
      }
    };
    check();
    const timer = setInterval(check, 3000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);
  return online;
}

export type LiveMessage = { type: string; [key: string]: unknown };

/** Calls onChange whenever the server reports a change (Server-Sent Events, reconnects by itself). */
export function useLiveUpdates(onChange: (msg: LiveMessage) => void) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);
  useEffect(() => {
    const source = new EventSource('/api/stream');
    source.onmessage = (e) => {
      try {
        callback.current(JSON.parse(e.data));
      } catch {
        callback.current({ type: 'unknown' });
      }
    };
    return () => source.close();
  }, []);
}
