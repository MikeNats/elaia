import { describe, expect, it, vi } from 'vitest';
import { CALLS } from '@/server/services/tools/calls';
import { pluginWorkflow } from '@/server/services/tools/plugin';
import { guarded, NOT_TRUSTED_TOOL, NotTrustedError, type Workflow } from '@/server/services/tools';
import { FAKE_INFO } from '../../../../support/fakePlugin';

const DONE = { said: [], step: { kind: 'done' as const } };
const ASK = { answers: {}, go: false, platform: 'claude' };
// A plugin that is not there: a call that got through would fail with "was not found".
const base = () =>
  pluginWorkflow(
    { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} },
    { info: FAKE_INFO, offers: new Set(CALLS) },
  );
const no = async () => false;

describe('guarded', () => {
  it('refuses every command that can run the repo, with a rejected promise', async () => {
    const g = guarded(base(), no);
    const calls = [
      g.setupNext('/p', ASK),
      g.setupAnswer('/p', { ...ASK, id: 'start', choice: 'yes' }),
      g.create('/p', 'idea'),
      g.startWork('/p', 'T'),
      g.close('/p', 'T'),
      g.cancel('/p', 'T'),
    ];
    for (const call of calls) await expect(call).rejects.toThrow(NOT_TRUSTED_TOOL);
  });

  it('lets reads through', async () => {
    const tickets = vi.fn(async () => []);
    const wf: Workflow = { ...base(), tickets };
    const g = guarded(wf, no);
    await expect(g.tickets('/p')).resolves.toEqual([]);
    expect(g.planFile('T')).toBe(wf.planFile('T'));
  });

  it('asks at each call, so a Trust pressed later counts at once', async () => {
    const setupNext = vi.fn(async () => DONE);
    let trusted = false;
    const g = guarded({ ...base(), setupNext }, async () => trusted);
    await expect(g.setupNext('/p', ASK)).rejects.toBeInstanceOf(NotTrustedError);
    trusted = true;
    await expect(g.setupNext('/p', ASK)).resolves.toEqual(DONE);
    expect(setupNext).toHaveBeenCalledOnce();
  });

  it('tells the caller once for each refused call, and not for reads', async () => {
    const refused = vi.fn();
    const g = guarded(base(), no, refused);
    await expect(g.close('/p', 'T')).rejects.toBeInstanceOf(NotTrustedError);
    g.planFile('T');
    expect(refused).toHaveBeenCalledOnce();
  });
});
