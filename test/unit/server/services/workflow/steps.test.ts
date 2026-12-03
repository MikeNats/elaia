import { describe, expect, it } from 'vitest';
import { DescribeSchema } from '@/server/services/workflow/pluginShapes';
import { pluginWorkflow } from '@/server/services/workflow/pluginWorkflow';
import { TicketSchema } from '@/shared';
import { FAKE_INFO } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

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

  it('a stage may be optional; an older plugin sends none, and it still loads', () => {
    const stages = [
      { id: 'review', label: 'Review' },
      { id: 'changes', label: 'Changes', optional: true },
    ];
    const info = DescribeSchema.parse({ ...FAKE_INFO, stages });
    expect(info.stages[1]).toEqual({ id: 'changes', label: 'Changes', optional: true });
    expect(info.stages[0]).not.toHaveProperty('optional');
    const w = pluginWorkflow(
      { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} },
      { info, offers: new Set() },
    );
    expect(w.stages[1]).toMatchObject({ optional: true });
  });

  it('a ticket from an older plugin used no optional step; a newer one says which', () => {
    const old: Record<string, unknown> = { ...makeTicket() };
    delete old.usedSteps;
    expect(TicketSchema.parse(old).usedSteps).toEqual([]);
    const used = TicketSchema.parse(makeTicket({ usedSteps: ['changes'] }));
    expect(used.usedSteps).toEqual(['changes']);
  });

  it('where the coder runs: outside the chat unless the plugin says in-chat', () => {
    const plugin = { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} };
    const of = (info: object) =>
      pluginWorkflow(plugin, { info: DescribeSchema.parse(info), offers: new Set() });
    expect(of(FAKE_INFO).coderInChat).toBe(false);
    expect(of({ ...FAKE_INFO, coder: 'outside' }).coderInChat).toBe(false);
    expect(of({ ...FAKE_INFO, coder: 'in-chat' }).coderInChat).toBe(true);
    expect(() => DescribeSchema.parse({ ...FAKE_INFO, coder: 'somewhere' })).toThrow();
  });
});
