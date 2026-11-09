import {
  chatKey,
  type ChatButtons,
  type LiveAgent,
  type ProjectState,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { useFolds } from '@/client/components/Fold';
import type { Post } from '@/client/services/toServer';
import { Buttons } from './Buttons';
import { LiveAgents, TokenTable } from './RightExtras';

interface RightColumnProps {
  project: ProjectState;
  ticket: Ticket | null;
  threadRef: ChatRef;
  agents?: LiveAgent[];
  // What this ticket's coder said last.
  coderNow?: string;
  // This chat is working now.
  busy?: boolean;
  // What you can do in this chat now.
  buttons?: ChatButtons;
  post: Post;
}

// The right column: the ticket's steps, what you can do now with its links, then Tokens.
export function RightColumn({ project, ticket, threadRef, post, ...live }: RightColumnProps) {
  const fold = useFolds(chatKey(threadRef));
  return (
    <div className="facts">
      {ticket && (
        <Steps
          stages={project.stages ?? []}
          ticket={ticket}
          now={live.coderNow}
          busy={live.busy ?? false}
          fold={fold}
        />
      )}
      <Buttons shown={live.buttons} threadRef={threadRef} post={post}>
        {ticket?.worktree && <TicketLinks project={project.path} ticket={ticket.id} post={post} />}
      </Buttons>
      <LiveAgents agents={live.agents ?? []} />
      <TokenTable
        project={project}
        threadRef={threadRef}
        ticketId={ticket?.id ?? null}
        {...fold('tokens', false)}
      />
    </div>
  );
}

// Only for a ticket with a worktree: its diff, and its folder in a new window.
function TicketLinks({ project, ticket, post }: { project: string; ticket: string; post: Post }) {
  return (
    <>
      <button className="link" onClick={() => post({ type: 'open-diff', project, ticket })}>
        Open diff
      </button>
      <button className="link" onClick={() => post({ type: 'open-folder', project, ticket })}>
        Open worktree
      </button>
    </>
  );
}

const MARKS = { done: '✓', now: '●', next: '○' } as const;
const CHECKS = { passed: 'all checks pass', failed: 'checks failed' } as const;

type Stage = NonNullable<ProjectState['stages']>[number];
type StepState = keyof typeof MARKS;

// What one step says, in short facts from the ticket, newest commit first. Empty: nothing to open.
function stepLines(stage: Stage, t: Ticket): string[] {
  if (stage.shows === 'commits') return [...t.commits].reverse();
  if (stage.shows === 'checks') return t.checks ? [CHECKS[t.checks]] : [];
  if (stage.shows !== 'review') return [];
  if (t.review.state === 'running') return ['reviewing'];
  if (t.review.state === 'clean') return ['clean'];
  return t.review.findings.map((f) => `problem: ${f}`);
}

interface StepRowProps {
  stage: Stage;
  state: StepState;
  ticket: Ticket;
  now?: string | undefined;
  busy: boolean;
  fold: ReturnType<typeof useFolds>;
}

// The step now's dot fades in and out while something runs. It holds still while you wait, and
// while its open list shows the Working row, whose own dot says so.
const markClass = (state: StepState, moving: boolean) => {
  if (state !== 'now') return 'step-mark';
  return `step-mark step-dot${moving ? ' moving' : ''}`;
};

// One step: its mark and name. A step done or now with something to say folds; now starts open.
function StepRow({ stage, state, ticket, now, busy, fold }: StepRowProps) {
  const lines = stepLines(stage, ticket);
  // The coder's live line goes under the step now: Build, or Changes after the review.
  const working = state === 'now' && ticket.builder === 'running';
  const doing = now?.replace(/^→ /, '');
  const running = ticket.working || busy;
  const name = (moving: boolean) => (
    <>
      <span className={markClass(state, moving)}>{MARKS[state]}</span>
      <span>{stage.label}</span>
    </>
  );
  // A step still to come is locked. The empty arrow keeps every row lined up.
  if (state === 'next' || (lines.length === 0 && !working))
    return (
      <li className={`step ${state}`}>
        <div className="step-plain">
          <span className="fold-mark" />
          {name(running)}
        </div>
      </li>
    );
  const { open, onToggle } = fold(`step-${stage.id}`, state === 'now');
  return (
    <li className={`step ${state}`}>
      <button className="step-title" aria-expanded={open} onClick={onToggle}>
        <span className="fold-mark">{open ? '▾' : '▸'}</span>
        {name(running && !(open && working))}
      </button>
      {open && (
        <ul className="step-lines">
          {working && (
            <li className="step-working">
              <span className="live-dot" aria-hidden="true" />
              {doing ? `Working on: ${doing}` : 'Working…'}
            </li>
          )}
          {lines.map((line, i) => (
            <li
              key={`${i}:${line}`}
              className={stage.shows === 'commits' ? 'step-commit' : undefined}
            >
              {line}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// The tool's own steps: done ✓, now a blue ●, the rest to come. No steps from the tool: none.
function Steps({
  stages,
  ticket,
  now,
  busy,
  fold,
}: {
  stages: Stage[];
  ticket: Ticket;
  now?: string | undefined;
  busy: boolean;
  fold: ReturnType<typeof useFolds>;
}) {
  if (stages.length === 0) return null;
  // An optional step shows only for a ticket that is at it, or used it.
  const shown = stages.filter(
    (s) => !s.optional || s.id === ticket.step || ticket.usedSteps.includes(s.id),
  );
  const at = shown.findIndex((s) => s.id === ticket.step);
  const state = (i: number): StepState => (at < 0 || i > at ? 'next' : i < at ? 'done' : 'now');
  return (
    <section className="facts-section">
      <h3>Steps</h3>
      <ol className="steps">
        {shown.map((s, i) => (
          <StepRow key={s.id} stage={s} state={state(i)} {...{ ticket, now, busy, fold }} />
        ))}
      </ol>
    </section>
  );
}
