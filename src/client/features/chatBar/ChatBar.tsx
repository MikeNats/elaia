import { type ReactNode, useCallback, useRef, useState } from 'react';
import {
  type ChatRef,
  type CommitChoice,
  type ToServer,
  type LiveAgent,
  chatKey,
  type ScreenState,
} from '@/shared';
import type { Post } from '@/client/services/toServer';
import { PlusButton } from '@/client/features/write/MessageBox';
import { SlashMenu, PickPill, type PillChoice, useCloseMenu } from '@/client/components/Menu';

// The row under a chat's input: + / ● N agents (model effort) Commit on the left, the buttons
// you pass on the right.
export function ChatBar(p: {
  threadRef: ChatRef;
  bar: ChatBarInfo;
  post: Post;
  onFiles(files: File[]): void;
  onCommand(name: string): void;
  // What you typed after a / at the start of the box, or null.
  typed: string | null;
  children: ReactNode;
}) {
  return (
    <div className="chat-bar">
      <PlusButton onFiles={p.onFiles} />
      <SlashMenu commands={p.bar.commands} typed={p.typed} onPick={p.onCommand} />
      <AgentsPill agents={p.bar.agents} />
      <ModelPill threadRef={p.threadRef} bar={p.bar} post={p.post} />
      <CommitPill threadRef={p.threadRef} commit={p.bar.commit} post={p.post} />
      <div className="chat-bar-right">{p.children}</div>
    </div>
  );
}

const CHOICES: PillChoice<CommitChoice>[] = [
  { id: 'commit', label: 'Commit', says: 'The agent may commit.' },
  { id: 'no-commit', label: 'No commit', says: 'The agent may not commit.' },
];

// May this chat's agent commit? With No commit, Commit all now runs one turn that commits.
export function CommitPill(p: { threadRef: ChatRef; commit: CommitChoice; post: Post }) {
  return (
    <>
      <PickPill
        title="Commit: the agent in this chat may make git commits. No commit: it may not, so you see one diff first."
        items={CHOICES}
        chosen={p.commit}
        onPick={(commit) => p.post({ type: 'set-commit', ...p.threadRef, commit })}
      />
      {p.commit === 'no-commit' && (
        <button
          className="link bar-link"
          title="One turn: the agent commits all the changes now. No commit stays on after it."
          onClick={() => p.post({ type: 'commit-now', ...p.threadRef })}
        >
          Commit all now
        </button>
      )}
    </>
  );
}

// The model and effort for this chat, as one pill. A pick is saved for this chat and used
// from the next message. The real model name shows once a turn said it.
export function ModelPill({
  threadRef,
  bar,
  post,
}: {
  threadRef: ChatRef;
  bar: ChatBarInfo;
  post: Post;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useCloseMenu(anchor, open, close);
  const name = bar.modelName ?? bar.models.find((m) => m.id === bar.model)?.label ?? 'Default';
  const effort = bar.effort === 'default' ? null : bar.efforts.find((e) => e.id === bar.effort);
  const pick = (message: ToServer) => {
    post(message);
    close();
  };
  return (
    <div className="bar-menu-anchor" ref={anchor}>
      <button
        className="bar-pill"
        title={MODEL_SAYS}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{name}</span>
        {effort && <span>{effort.label}</span>}
      </button>
      {open && (
        <div className="bar-menu" role="menu">
          {bar.models.length > 0 && (
            <Group
              title="Model"
              items={bar.models}
              chosen={bar.model}
              onPick={(model) => pick({ type: 'set-model', ...threadRef, model })}
            />
          )}
          {bar.efforts.length > 0 && (
            <Group
              title="Effort"
              items={bar.efforts}
              chosen={bar.effort}
              onPick={(effort) => pick({ type: 'set-effort', ...threadRef, effort })}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Group(p: { title: string; items: Choice[]; chosen: string; onPick(id: string): void }) {
  return (
    <div role="group" aria-label={p.title}>
      <div className="menu-title">{p.title}</div>
      {p.items.map((item) => (
        <button
          key={item.id}
          role="menuitemradio"
          aria-checked={item.id === p.chosen}
          className="menu-item"
          onClick={() => p.onPick(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

// ● N agents: the helper agents this chat runs now. The dot is lit while any run; hover for
// their names.
export const AGENTS_SAYS = 'Helper agents this chat runs now. Each one does a part of the work.';
export const MODEL_SAYS =
  'Model and effort for this chat. Effort: how long the agent thinks before it answers. A pick counts from your next message.';

export function AgentsPill({ agents }: { agents: LiveAgent[] }) {
  const n = agents.length;
  return (
    <span
      className={`bar-agents${n > 0 ? ' lit' : ''}`}
      title={[AGENTS_SAYS, ...agents.map((a) => `• ${a.about}`)].join('\n')}
    >
      <span className="dot">●</span> {n} {n === 1 ? 'agent' : 'agents'}
    </span>
  );
}

export interface Choice {
  id: string;
  label: string;
}

// What the bar under a chat's input shows.
export interface ChatBarInfo {
  models: Choice[];
  efforts: Choice[];
  // This chat's picks.
  model: string;
  effort: string;
  // The real model name, once a turn in this chat said it ("Opus 5.5").
  modelName: string | null;
  // The agent's slash commands in this project; null until a turn says them.
  commands: string[] | null;
  // Helper agents this chat runs now.
  agents: LiveAgent[];
  // Whether this chat's agent may commit.
  commit: CommitChoice;
}

export function barOf(snapshot: ScreenState, ref: ChatRef): ChatBarInfo {
  const key = chatKey(ref);
  return {
    models: snapshot.models ?? [],
    efforts: snapshot.efforts ?? [],
    model: snapshot.chosenModels?.[key] ?? 'default',
    effort: snapshot.chosenEfforts?.[key] ?? 'default',
    modelName: snapshot.modelNames?.[key] ?? null,
    commands: snapshot.slashCommands?.[ref.project] ?? null,
    agents: snapshot.agents?.[key] ?? [],
    commit: snapshot.chosenCommits?.[key] ?? 'commit',
  };
}
