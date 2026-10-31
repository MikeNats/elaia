import { useRef, useState } from 'react';
import type { InspectFile } from '@/shared';
import { saveState, vscodeApi } from '../services/toServer';

const HEIGHT = 300;
const MIN = 120;
// The chat under the code keeps at least this much.
const ROOM = 220;

// The code's height, remembered per tab. Drag the line under it.
export function useHeight() {
  const saved = (vscodeApi().getState() as { inspectHeight?: number } | null)?.inspectHeight;
  const [px, setPx] = useState(saved ?? HEIGHT);
  const start = useRef<{ y: number; px: number } | null>(null);
  const set = (to: number) => {
    const next = Math.round(Math.min(window.innerHeight - ROOM, Math.max(MIN, to)));
    setPx(next);
    saveState({ inspectHeight: next });
  };
  return { px, set, start };
}

export function Tabs(p: {
  files: InspectFile[];
  shown?: string;
  latest: string | null;
  pick(f: string): void;
}) {
  return (
    <div className="inspect-files">
      {p.files.map((f) => (
        <button
          key={f.path}
          className={`inspect-file${f.path === p.shown ? ' shown' : ''}`}
          title={f.path}
          onClick={() => p.pick(f.path)}
        >
          {f.path.split('/').pop()}
          {f.path === p.latest && <span className="inspect-here"> ◀ coder is here</span>}
        </button>
      ))}
    </div>
  );
}

// The line under the code: drag it to give the code or the chat more room.
export function HeightHandle({ height }: { height: ReturnType<typeof useHeight> }) {
  return (
    <div
      className="inspect-handle"
      role="separator"
      aria-orientation="horizontal"
      title="Drag to give the code or the chat more room"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        height.start.current = { y: e.clientY, px: height.px };
      }}
      onPointerMove={(e) => {
        const s = height.start.current;
        if (s) height.set(s.px + e.clientY - s.y);
      }}
      onPointerUp={() => (height.start.current = null)}
    />
  );
}
