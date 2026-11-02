import { describe, expect, it } from 'vitest';
import { DescribeSchema } from '@/server/services/workflow/pluginCalls';
import { pluginWorkflow } from '@/server/services/workflow/pluginWorkflow';
import { TicketSchema } from '@/shared';
import { FAKE_INFO } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

describe("the tool's steps (optional)", () => {
  it('a ticket with no step: step is null', () => {
    const old: Record<string, unknown> = { ...makeTicket() };
    delete old.step;
    expect(TicketSchema.parse(old).step).toBeNull();
  });

  it('an older plugin or notebook still sends asks: it is dropped, the ticket loads', () => {
    const parsed = TicketSchema.parse({
      ...makeTicket(),
      asks: { id: 'q', text: 'x', choices: [] },
    });
    expect(parsed).not.toHaveProperty('asks');
  });

  it('a ticket with a step keeps it', () => {
    expect(TicketSchema.parse(makeTicket({ step: 'review' })).step).toBe('review');
  });

  it('an older plugin that still sends block rules loads: they are dropped', () => {
    const old = { ...FAKE_INFO, worktreesDir: '.w', lockedFiles: [], blocked: { planning: 'x' } };
    const info = DescribeSchema.parse(old);
    expect(info).not.toHaveProperty('blocked');
    expect(info).not.toHaveProperty('lockedFiles');
    expect(info.allowedTools).toEqual(FAKE_INFO.allowedTools);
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
});
