import type { InspectView, Ticket } from '@/shared';
import type { InspectAction, InspectNav } from './useInspect';

function Small(p: { label: string; title: string; on: boolean; click(): void }) {
  return (
    <button className="inspect-btn" title={p.title} disabled={!p.on} onClick={p.click}>
      {p.label}
    </button>
  );
}

function stateText(view: InspectView, nav: InspectNav, builder: Ticket['builder']): string {
  if (nav.at !== null) return `◷ moment ${nav.at + 1} of ${nav.count}`;
  const step = view.now && view.map ? ` · step ${view.now}/${view.map.steps.length}` : '';
  if (view.paused) return `❚❚ paused${step}`;
  if (builder !== 'running' && builder !== 'stalled') return `○ the coder is not running${step}`;
  return `● working${step}${view.nextPause ? ' · pauses at the next moment' : ''}`;
}

// Inspect's buttons, small, like a debugger's. Pause, Continue and Next only when the tool can.
export function InspectBar(p: {
  view: InspectView;
  nav: InspectNav;
  builder: Ticket['builder'];
  control(action: InspectAction): void;
}) {
  const { view, nav } = p;
  const working = p.builder === 'running' || p.builder === 'stalled';
  return (
    <div className="inspect-bar">
      {view.can.pause && (
        <>
          <Small
            label="⏸ Pause"
            title="The coder ends this step, then waits (or type pause)"
            on={working && !view.paused}
            click={() => p.control('pause')}
          />
          <Small
            label="▶ Continue"
            title="The coder goes on (or type continue)"
            on={view.paused}
            click={() => p.control('continue')}
          />
          <Small
            label="⏭ Next"
            title="Go on to the next key moment, then pause (or type next)"
            on={view.paused}
            click={() => p.control('next')}
          />
        </>
      )}
      <Small
        label="⏮ Back"
        title="An earlier moment. Look only: nothing is undone (or type back)"
        on={nav.count > 0 && nav.at !== 0}
        click={nav.back}
      />
      <Small
        label="⏩ Live"
        title="Back to now (or type live)"
        on={nav.at !== null}
        click={nav.live}
      />
      <span className="inspect-state">{stateText(view, nav, p.builder)}</span>
    </div>
  );
}
