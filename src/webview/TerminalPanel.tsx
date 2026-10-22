import { useEffect, useRef, useState } from 'react';
import type { ToWebview } from '@/shared';
import type { Post } from './host';
import { useTerminalBar } from './useTerminalBar';
import { startShell, type Shell } from './xterm';

// The host's shell, shown in `box`. It starts on the first open and keeps running while the
// terminal is hidden. When it exits, the terminal closes; the next open starts a new one.
function useShell(open: boolean, project: string | null, post: Post, onExit: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const shell = useRef<Shell | null>(null);
  const focus = useRef(false);
  const exit = useRef(onExit);
  exit.current = onExit;

  useEffect(() => {
    if (!open || !box.current) return;
    shell.current ??= startShell(box.current, project, post);
    if (focus.current) shell.current.term.focus();
    focus.current = false;
  }, [open, project, post]);

  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<ToWebview>) => {
      const running = shell.current;
      if (!running) return;
      if (data.type === 'shell-output') {
        if (data.replay) running.term.reset();
        running.term.write(data.data);
      } else if (data.type === 'shell-exit') {
        running.dispose();
        shell.current = null;
        exit.current();
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      shell.current?.dispose();
      shell.current = null;
    };
  }, []);

  return { box, focusOnOpen: () => (focus.current = true) };
}

// The terminal's top edge: drag it to resize, double-click for the default height.
function Handle({ bar }: { bar: ReturnType<typeof useTerminalBar> }) {
  const start = useRef<{ y: number; height: number } | null>(null);
  const [active, setActive] = useState(false);
  const stop = () => {
    start.current = null;
    setActive(false);
  };
  return (
    <div
      className={`terminal-handle${active ? ' active' : ''}`}
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the terminal"
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, height: bar.height };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (start.current) bar.resize(start.current.height - (e.clientY - start.current.y));
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={bar.reset}
    />
  );
}

// The terminal at the bottom of the Elaia tab, full width. A click on its bar opens it, the
// next click hides it. It starts in the folder of the project you are on.
export function TerminalPanel({ project, post }: { project: string | null; post: Post }) {
  const bar = useTerminalBar();
  const { box, focusOnOpen } = useShell(bar.open, project, post, bar.close);
  return (
    <section className="terminal">
      {bar.open && <Handle bar={bar} />}
      <button
        className="terminal-bar"
        aria-expanded={bar.open}
        title={bar.open ? 'Hide the terminal' : 'Show the terminal'}
        onClick={() => {
          if (!bar.open) focusOnOpen();
          bar.toggle();
        }}
      >
        {bar.open ? '▾' : '▸'} Terminal
      </button>
      <div ref={box} className="terminal-box" style={{ height: bar.height }} hidden={!bar.open} />
    </section>
  );
}
