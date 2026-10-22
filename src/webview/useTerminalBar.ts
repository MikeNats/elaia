import { useCallback, useEffect, useState } from 'react';
import { saveState, vscodeApi } from './host';

const DEFAULT = 240;
const MIN = 80;
// The chat above keeps at least this much.
const ROOM = 160;

function saved(): { open?: boolean; height?: number } | undefined {
  const state = vscodeApi().getState() as { terminal?: { open?: boolean; height?: number } } | null;
  return state?.terminal;
}

// Is the terminal open, and how tall. Both are remembered per tab.
export function useTerminalBar() {
  const [open, setOpen] = useState(() => saved()?.open === true);
  const [height, setHeight] = useState(() => saved()?.height ?? DEFAULT);

  useEffect(() => {
    saveState({ terminal: { open, height } });
  }, [open, height]);

  const resize = useCallback((to: number) => {
    setHeight(Math.round(Math.min(window.innerHeight - ROOM, Math.max(MIN, to))));
  }, []);
  const reset = useCallback(() => resize(DEFAULT), [resize]);
  const toggle = useCallback(() => setOpen((now) => !now), []);
  const close = useCallback(() => setOpen(false), []);
  return { open, toggle, close, height, resize, reset };
}
