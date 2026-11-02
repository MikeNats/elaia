import { useState } from 'react';
import {
  chatKey,
  type ChatButtons,
  type LiveAgent,
  type ProjectState,
  type ChatLine,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { useFolds, Fold, type FoldState, Fact } from '@/client/components/Fold';
import type { Post } from '@/client/services/toServer';
import { prLabel, time } from '@/client/utils/format';
import { Markdown } from '@/client/components/Markdown';
import { Buttons } from './Buttons';
import { LiveAgents, TokenTable } from './RightExtras';

interface RightColumnProps {
  project: ProjectState;
  ticket: Ticket | null;
  threadRef: ChatRef;
  agents?: LiveAgent[];
  // What this ticket's coder said lately, oldest first.
  coderLines?: string[];
  // This ticket's chat: its hidden status lines are the activity.
  entries?: ChatLine[];
  // What you can do in this chat now.
  buttons?: ChatButtons;
  post: Post;
}

// The right column: what you can do now, never folded, then the facts about this chat. Tokens and
// Activity start folded, the test list open. A ready ticket's test list sits under its buttons.
export function RightColumn({ project, ticket, threadRef, post, ...live }: RightColumnProps) {
  const fold = useFolds(chatKey(threadRef));
  const ready = ticket?.stage === 'ready';
  return (
    <div className="facts">
      <Buttons shown={live.buttons} threadRef={threadRef} post={post}>
        {ready && ticket.criteria.length > 0 && (
          <>
            <h3>How to test it by hand</h3>
            <TestList ticket={ticket} />
          </>
        )}
      </Buttons>
      <LiveAgents agents={live.agents ?? []} />
      {ticket && (
        <CoderLines lines={live.coderLines ?? []} working={ticket.builder === 'running'} />
      )}
      <About project={project} ticket={ticket} post={post} />
      <TokenTable
        project={project}
        threadRef={threadRef}
        ticketId={ticket?.id ?? null}
        {...fold('tokens', false)}
      />
      {ticket && (
        <>
          <Steps stages={project.stages ?? []} step={ticket.step} />
          <Activity
            entries={live.entries ?? []}
            commits={ticket.commits}
            working={ticket.builder === 'running'}
            {...fold('activity', false)}
          />
          {!ready && <HowToTest ticket={ticket} {...fold('qa', true)} />}
          <PullRequest ticket={ticket} />
        </>
      )}
    </div>
  );
}

// `code` in a criterion shows in the editor font; the rest stays plain text.
function Inline({ text }: { text: string }) {
  return <>{text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>;
}

// A criterion often reads "start → action → what you see": one line each.
function TestSteps({ text }: { text: string }) {
  const parts = text.split(' → ');
  if (parts.length < 3) return <Inline text={text} />;
  const steps = [
    ['Start', parts[0]],
    ['Do', parts[1]],
    ['See', parts.slice(2).join(' → ')],
  ];
  return (
    <div className="qa-steps">
      {steps.map(([label, value]) => (
        <div key={label} className="qa-step">
          <span className="qa-step-label">{label}</span>
          <span>
            <Inline text={value ?? ''} />
          </span>
        </div>
      ))}
    </div>
  );
}

// The acceptance criteria: what you test by hand, numbered as "QA did not check" counts them.
export function TestList({ ticket }: { ticket: Ticket }) {
  return ticket.criteria.map((c, i) => (
    <div key={c.id} className="qa-card">
      <div className="qa-id">
        ○ {i + 1}. {c.id}
      </div>
      <TestSteps text={c.text} />
    </div>
  ));
}

// The same list in its own section, while the ticket is not ready yet.
export function HowToTest({ ticket, ...fold }: FoldState & { ticket: Ticket }) {
  if (ticket.criteria.length === 0) return null;
  return (
    <Fold title="How to test it by hand" {...fold}>
      <TestList ticket={ticket} />
    </Fold>
  );
}

// Where the work went: the PR link.
export function PullRequest({ ticket }: { ticket: Ticket }) {
  return (
    <section className="facts-section">
      <h3>Pull request</h3>
      {ticket.prUrl ? (
        <a className="pr-link" href={ticket.prUrl} title={ticket.prUrl}>
          {prLabel(ticket.prUrl)}
        </a>
      ) : (
        <p className="muted">Not opened yet.</p>
      )}
    </section>
  );
}

interface AboutProps {
  project: ProjectState;
  ticket: Ticket | null;
  post: Post;
}

// Only for a ticket with a worktree: its diff, and its folder in a new window.
function TicketLinks({ project, ticket, post }: { project: string; ticket: string; post: Post }) {
  return (
    <div className="ticket-links">
      <button className="link" onClick={() => post({ type: 'open-diff', project, ticket })}>
        Open diff
      </button>
      <button className="link" onClick={() => post({ type: 'open-folder', project, ticket })}>
        Open worktree
      </button>
    </div>
  );
}

export function About({ project, ticket, post }: AboutProps) {
  const blocking = ticket?.review.findings ?? [];
  return (
    <section className="facts-section">
      <h2>{ticket ? 'Ticket' : 'Project'}</h2>
      {ticket && (
        <>
          <Fact label="Stage" value={ticket.summary} />
          <Fact label="Coder" value={ticket.builder} />
          <Fact label="Checks" value={ticket.checks ?? '—'} />
          <Fact label="Review" value={ticket.review.state} />
          {blocking.map((f, i) => (
            <p key={i} className="finding">
              ⚠️ {f}
            </p>
          ))}
          {ticket.worktree && <TicketLinks project={project.path} ticket={ticket.id} post={post} />}
        </>
      )}
      {!ticket && <Fact label="Open tickets" value={String(project.tickets.length)} />}
    </section>
  );
}

const MARKS = { done: '✓', now: '●', next: '○' } as const;

// The tool's own steps in a row: done ✓, now a blue ●, the rest to come. No steps from the tool: none.
export function Steps({
  stages,
  step,
}: {
  stages: { id: string; label: string }[];
  step: string | null;
}) {
  if (stages.length === 0) return null;
  const at = stages.findIndex((s) => s.id === step);
  const state = (i: number) => (at < 0 || i > at ? 'next' : i < at ? 'done' : 'now');
  return (
    <section className="facts-section">
      <h3>Steps</h3>
      <ol className="steps">
        {stages.map((s, i) => (
          <li key={s.id} className={`step ${state(i)}`}>
            <span className={`step-mark${state(i) === 'now' ? ' step-dot' : ''}`}>
              {MARKS[state(i)]}
            </span>
            <span>{s.label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const SHOWN = 5;

// What the ticket's coder said and did lately, newest first. Older lines wait behind Show more.
export function CoderLines({ lines, working }: { lines: string[]; working: boolean }) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const newest = [...lines].reverse();
  const shown = all ? newest : newest.slice(0, SHOWN);
  const more = newest.length - shown.length;
  return (
    <section className="facts-section">
      <div className="commits-head">
        {working && <span className="live-dot" aria-hidden="true" />}
        <span>{working ? 'Coder now' : 'Coder said'}</span>
      </div>
      <ul className="coder-lines">
        {shown.map((line, i) => (
          <li key={`${newest.length - i}:${line}`}>{line}</li>
        ))}
      </ul>
      {more > 0 && (
        <button className="link" onClick={() => setAll(true)}>
          Show more ({more})
        </button>
      )}
    </section>
  );
}

const KEEP = 30;

// A status line from the workflow tool: saved for here, not shown in the chat.
const isStatus = (e: ChatLine) =>
  e.source === 'tool' && !e.shown && (e.kind === 'progress' || e.kind === 'finding');
const isReport = (e: ChatLine) => e.source === 'tool' && e.kind === 'report';

// The ticket's commits, newest first, read from the ticket itself: the chat keeps no status
// lines. While the coder works a live dot says so, and each new commit slides in.
function Commits({ commits, working }: { commits: string[]; working: boolean }) {
  if (commits.length === 0 && !working) return null;
  return (
    <div className="commits">
      <div className="commits-head">
        {working && <span className="live-dot" aria-hidden="true" />}
        <span>{working ? 'Coder working' : 'Commits'}</span>
        <span className="commits-count">{commits.length}</span>
      </div>
      <ol className="commits-list">
        {[...commits].reverse().map((commit, i) => (
          // Its place from the oldest: a new commit is the only row that mounts, so only it slides in.
          <li
            key={`${commits.length - i}:${commit}`}
            className={i === 0 ? 'commit commit-latest' : 'commit'}
            title={commit}
          >
            {commit}
          </li>
        ))}
      </ol>
    </div>
  );
}

// What happened in this ticket, oldest first: the chat stays quiet, the details live here.
// A run's report sits under its own line, one click away.
export function Activity({
  entries,
  commits = [],
  working = false,
  ...fold
}: FoldState & { entries: ChatLine[]; commits?: string[]; working?: boolean }) {
  const lines = entries
    .map((e, i) => ({ e, title: isReport(e) ? (entries[i - 1]?.text ?? 'Report') : '' }))
    .filter(({ e }) => isStatus(e) || isReport(e))
    .slice(-KEEP);
  return (
    <Fold title="Activity" {...fold}>
      <Commits commits={commits} working={working} />
      {lines.length === 0 && commits.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ul className="activity">
          {lines.map(({ e, title }, i) => (
            <li key={`${e.at}-${i}`} className={e.kind === 'finding' ? 'activity-finding' : ''}>
              {isReport(e) ? (
                <details>
                  <summary>
                    <span className="activity-time">{time(e.at)}</span> {title}
                  </summary>
                  <Markdown text={e.text} />
                </details>
              ) : (
                <>
                  <span className="activity-time">{time(e.at)}</span> {e.text}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}
