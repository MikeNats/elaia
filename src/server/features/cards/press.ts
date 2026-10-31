import { cardKey, type LineAction, type ChatLine, type ChatRef } from '@/shared';
import { notRunPlugin, runPlugin } from '../setup/addTool';
import { bringCardUp, cardDone, closeCards } from './line';
import { useDefault } from '../setup/defaultTool';
import { approveEpic } from '../epics/approve';
import { cutTickets } from '../epics/plan';
import { pressRule } from '../tickets/rulesToKeep/press';
import { offerPick, useTool } from '../setup/pickTool';
import { setupStep, skipSetup, startSetup } from '../setup/steps';
import { cancelTicket, closeTicket, merge, push } from '../tickets/buttons';
import { startTicket } from '../tickets/start';
import { notNowTrust, trustRepo } from '../setup/trust/card';
import { answerTool } from './toolQuestion';
import type { AppState } from '../../store/types';

// A button Elaia can press for you. Not: links (VS Code opens those), and reply or allow cards
// (your message itself answers them).
export function pressable(action: LineAction): boolean {
  return !['open', 'open-app', 'open-file', 'reply', 'allow', 'inspect-retry'].includes(
    action.kind,
  );
}

// Presses a card's button, as the panel does: the card closes, then the button does its work.
export async function press(app: AppState, ref: ChatRef, card: ChatLine, a: LineAction) {
  cardDone(app, ref, cardKey(card));
  const p = ref.project;
  const at = a.thread ? { ...ref, thread: a.thread } : ref;
  const ticket = { project: p, thread: a.value };
  switch (a.kind) {
    case 'use-tool':
      return useTool(app, p, a.value);
    case 'pick-tool':
      closeCards(app, ref, ['pick-tool']);
      return offerPick(app, p, true);
    case 'use-default':
      return useDefault(app, p);
    case 'run-plugin':
      return runPlugin(app, p, a.value);
    case 'not-run-plugin':
      return notRunPlugin(app, p, a.value);
    case 'setup':
      return startSetup(app, p);
    case 'skip-setup':
      return skipSetup(app, p);
    case 'trust':
      return trustRepo(app, p, a.value, at.thread);
    case 'not-trust':
      return notNowTrust(app, p, at.thread);
    case 'setup-step': {
      const [step = '', choice = ''] = a.value.split(':');
      return setupStep(app, p, step, choice);
    }
    case 'tool-answer': {
      const [ask = '', choice = ''] = a.value.split(':');
      return answerTool(app, at, ask, choice);
    }
    case 'approve-epic':
    case 'approve-tickets': {
      const [slug = '', plan] = a.value.split(':');
      return approveEpic(app, p, slug, a.kind === 'approve-epic' ? 'epic' : 'ticket', plan);
    }
    case 'cut-epic':
      return cutTickets(app, p, a.value);
    case 'push':
      return push(app, ticket);
    case 'merge':
      return merge(app, ticket);
    case 'close':
      return closeTicket(app, ticket);
    case 'cancel':
      return cancelTicket(app, ticket);
    case 'keep-rules':
      return pressRule(app, at, a.value);
    case 'start':
      return startTicket(app, p, a.value, at, true);
  }
}

// What you do to a card: press its button, close it, bring it under the newest answer, or answer
// the tool's question. `press` is for presses from outside the panel (the end-to-end run).
export const cardActions = (app: AppState) => ({
  cardDone: (ref: ChatRef, card: string) => cardDone(app, ref, card),
  bringCardUp: (ref: ChatRef) => bringCardUp(app, ref),
  answerTool: (ref: ChatRef, ask: string, choice: string) => answerTool(app, ref, ask, choice),
  press: (ref: ChatRef, card: ChatLine, action: LineAction) => press(app, ref, card, action),
  cutTickets: (project: string, slug: string) => cutTickets(app, project, slug),
});
