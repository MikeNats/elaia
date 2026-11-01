import type { ReactNode } from 'react';
import type { ChatRef } from '@/shared';
import { AgentsPill } from './AgentsPill';
import type { ChatBarInfo } from './barInfo';
import { CommitPill } from './CommitPill';
import type { Post } from '../../services/toServer';
import { ModelPill } from './ModelPill';
import { PlusButton } from '../write/PlusButton';
import { SlashMenu } from '../write/SlashMenu';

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
