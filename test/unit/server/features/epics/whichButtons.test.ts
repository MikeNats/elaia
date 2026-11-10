import { describe, expect, it } from 'vitest';
import { epicButtons } from '@/server/features/epics/epicChat';
import { EpicSchema } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { NO_BUTTONS } from '@/shared';

const brief = (key: string, dependsOn: string[] = []) => ({
  key,
  title: `Fix ${key}`,
  brief: key,
  dependsOn,
});
const epic = (tickets: ReturnType<typeof brief>[], over = {}) =>
  EpicSchema.parse({ title: 'Polish', goal: 'Make it nice', tickets, ...over });

describe('the buttons of an epic chat', () => {
  it('no tickets yet: Cut the tickets', () => {
    const b = epicButtons('polish', epic([]), false);
    expect(b.buttons).toEqual([{ kind: 'cut-epic', label: 'Cut the tickets', value: 'polish' }]);
    expect(b.says[0]).toContain('Brainstorm first');
  });

  it('tickets cut: the two Approve buttons, each for this plan alone, and no list of tickets', () => {
    const cut = epic([brief('a'), brief('b', ['a'])]);
    const b = epicButtons('polish', cut, false);
    const value = `polish:${planHash(cut)}`;
    expect(b.buttons).toEqual([
      { kind: 'approve-epic', label: 'Approve whole epic', value },
      { kind: 'approve-tickets', label: 'Approve tickets', value },
    ]);
    expect(b.says).toEqual([
      'Epic: Polish — 2 tickets',
      'Make it nice',
      'Runs in parallel where it can.',
    ]);
    expect(b.links[0]).toMatchObject({
      kind: 'open-file',
      value: 'docs/elaia/epics/polish/epic.json',
    });
  });

  it('a changed plan makes new buttons, so an old press approves nothing', () => {
    const before = epicButtons('polish', epic([brief('a')]), false).buttons[0]?.value;
    const after = epicButtons('polish', epic([brief('a'), brief('b')]), false).buttons[0]?.value;
    expect(after).not.toBe(before);
  });

  it('changed since you approved it: it says so', () => {
    const b = epicButtons('polish', epic([brief('a')]), true);
    expect(b.says.at(-1)).toBe(
      'The plan changed after you approved it. Approve it again to go on.',
    );
  });

  it('approved, or done: nothing to press', () => {
    expect(epicButtons('polish', epic([brief('a')], { status: 'approved' }), false)).toEqual(
      NO_BUTTONS,
    );
    expect(epicButtons('polish', epic([brief('a')], { status: 'done' }), false)).toEqual(
      NO_BUTTONS,
    );
  });
});
