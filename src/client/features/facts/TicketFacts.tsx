import {
  chatKey,
  type ChatButtons,
  type LiveAgent,
  type ProjectState,
  type ChatLine,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { About } from './About';
import { Activity } from './Activity';
import { Buttons } from './Buttons';
import { CoderLines } from './CoderLines';
import { useFolds } from '../../components/Fold';
import type { Post } from '../../services/toServer';
import { LiveAgents } from './LiveAgents';
import { PullRequest } from './PullRequest';
import { HowToTest, TestList } from './HowToTest';
import { Steps } from './Steps';
import { TokenTable } from './TokenTable';

interface FactsProps {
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
export function TicketFacts({ project, ticket, threadRef, post, ...live }: FactsProps) {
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
