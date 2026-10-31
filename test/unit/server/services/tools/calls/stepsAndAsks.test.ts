import { describe, expect, it } from 'vitest';
import { CALLS, DescribeSchema } from '@/server/services/tools/calls';
import { pluginWorkflow } from '@/server/services/tools/plugin';
import { TicketSchema } from '@/shared';
import { guarded, NOT_TRUSTED_TOOL } from '@/server/services/tools';
import { FAKE_INFO } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

const workflow = (offers: string[]) =>
  pluginWorkflow(
    { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} },
    { info: DescribeSchema.parse(FAKE_INFO), offers: new Set(offers) as Set<never> },
  );
const ASK = {
  id: 'rounds',
  text: 'Review: 3 rounds, 2 problems left.',
  choices: [{ id: 'more', label: 'Try 3 more rounds' }],
};

describe("the tool's steps and its question (all optional)", () => {
  it('a ticket with neither: step and asks are null', () => {
    const old: Record<string, unknown> = { ...makeTicket() };
    delete old.step;
    delete old.asks;
    const parsed = TicketSchema.parse(old);
    expect(parsed.step).toBeNull();
    expect(parsed.asks).toBeNull();
  });

  it('a ticket with both keeps them', () => {
    const parsed = TicketSchema.parse(makeTicket({ step: 'review', asks: ASK }));
    expect(parsed.step).toBe('review');
    expect(parsed.asks).toEqual(ASK);
  });

  it('a question with no choices, or a choice id with a colon, is refused', () => {
    expect(() => TicketSchema.parse(makeTicket({ asks: { ...ASK, choices: [] } }))).toThrow();
    const colon = { ...ASK, choices: [{ id: 'a:b', label: 'x' }] };
    expect(() => TicketSchema.parse(makeTicket({ asks: colon }))).toThrow();
  });

  it('describe with no stages has an empty list; the workflow passes stages on', () => {
    expect(DescribeSchema.parse(FAKE_INFO).stages).toEqual([]);
    const stages = [{ id: 'plan', label: 'Plan' }];
    const w = pluginWorkflow(
      { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} },
      { info: DescribeSchema.parse({ ...FAKE_INFO, stages }), offers: new Set() },
    );
    expect(w.stages).toEqual(stages);
  });

  it('a plugin with no answer tool: the answer is empty, nothing fails', async () => {
    const w = workflow(CALLS.filter((c) => c !== 'answer'));
    await expect(w.answer('/p', { id: 'T', ask: 'rounds', choice: 'more' })).resolves.toEqual({
      said: [],
      prompt: null,
    });
  });

  it('answer can run the repo: refused until you trust it', async () => {
    const g = guarded(workflow([...CALLS]), async () => false);
    await expect(g.answer('/p', { id: 'T', ask: 'rounds', choice: 'more' })).rejects.toThrow(
      NOT_TRUSTED_TOOL,
    );
  });
});
