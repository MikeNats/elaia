import { describe, expect, it, vi } from 'vitest';
import { CALLS } from '@/contract';
import { pluginWorkflow } from '@/plugins';
import { guarded, NOT_TRUSTED_TOOL, NotTrustedError, type Workflow } from '@/workflow';
import { GLAFKA_INFO } from '../../../plugins/glafka/info';

const OK = { code: 0, stdout: '', stderr: '' };
// A plugin that is not there: a call that got through would fail with "was not found".
const base = () =>
  pluginWorkflow(
    { id: 'glafka', command: '/nowhere/plugin', args: [], env: {} },
    { info: GLAFKA_INFO, offers: new Set(CALLS) },
  );
const no = async () => false;

describe('guarded', () => {
  it('refuses every command that can run the repo, with a rejected promise', async () => {
    const g = guarded(base(), no);
    const calls = [
      g.install('/p', 'claude'),
      g.setupFindings('/p'),
      g.keepFinding('/p', 'conventions'),
      g.changeFinding('/p', 'workspace'),
      g.create('/p', 'idea'),
      g.advance('/p', 'T'),
      g.startWork('/p', 'T'),
      g.startCoder('/p', 'T'),
      g.close('/p', 'T'),
      g.cancel('/p', 'T'),
    ];
    for (const call of calls) await expect(call).rejects.toThrow(NOT_TRUSTED_TOOL);
  });

  it('lets reads through, and checks each setup step when it runs', async () => {
    const run = vi.fn(async () => OK);
    const tickets = vi.fn(async () => []);
    const wf: Workflow = {
      ...base(),
      tickets,
      autoSetup: async () => [{ label: 'Mapping', done: 'Done.', run }],
    };
    let trusted = false;
    const g = guarded(wf, async () => trusted);
    await expect(g.tickets('/p')).resolves.toEqual([]);
    expect(g.planFile('T')).toBe(wf.planFile('T'));
    const [step] = await g.autoSetup('/p', ['map']);
    await expect(step?.run()).rejects.toBeInstanceOf(NotTrustedError);
    expect(run).not.toHaveBeenCalled();
    trusted = true;
    await expect(step?.run()).resolves.toEqual(OK);
    expect(run).toHaveBeenCalledOnce();
  });

  it('asks at each call, so a Trust pressed later counts at once', async () => {
    const install = vi.fn(async () => OK);
    let trusted = false;
    const g = guarded({ ...base(), install }, async () => trusted);
    await expect(g.install('/p', 'claude')).rejects.toBeInstanceOf(NotTrustedError);
    trusted = true;
    await expect(g.install('/p', 'claude')).resolves.toEqual(OK);
  });

  it('tells the caller once for each refused call, and not for reads', async () => {
    const refused = vi.fn();
    const g = guarded(base(), no, refused);
    await expect(g.close('/p', 'T')).rejects.toBeInstanceOf(NotTrustedError);
    g.planFile('T');
    expect(refused).toHaveBeenCalledOnce();
  });
});
