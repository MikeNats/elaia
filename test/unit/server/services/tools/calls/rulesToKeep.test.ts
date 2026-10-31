import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CALLS, RESULTS } from '@/server/services/tools/calls';
import { closePlugins, pluginWorkflow } from '@/server/services/tools/plugin';
import { guarded } from '@/server/services/tools';
import { FAKE_INFO, fakePlugin } from '../../../../../support/fakePlugin';

// A plugin that is not there: a call that got through would fail with "was not found".
const nowhere = { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} };
const RULE = { id: '1-a3f9c2d1', text: 'never log request bodies', from: 'you' };
const without = new Set<string>(CALLS.filter((c) => c !== 'rules-to-keep'));

afterAll(() => closePlugins());

describe('rules to keep, as the plugin gives them', () => {
  it('a plugin that offers none has none, and nothing is run', async () => {
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers: without });
    await expect(workflow.rulesToKeep('/p', 'T')).resolves.toEqual([]);
  });

  it('reading them needs no Trust: it runs nothing of the repo', async () => {
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers: without });
    await expect(guarded(workflow, async () => false).rulesToKeep('/p', 'T')).resolves.toEqual([]);
  });

  it('refuses a rule whose id could pass as a flag, or whose source is unknown', () => {
    const shape = RESULTS['rules-to-keep'];
    expect(shape.safeParse([RULE]).success).toBe(true);
    expect(shape.safeParse([{ ...RULE, id: '--all' }]).success).toBe(false);
    expect(shape.safeParse([{ ...RULE, from: 'robot' }]).success).toBe(false);
  });

  it('Close sends your Keep and Drop only when the card asked', async () => {
    const fake = fakePlugin();
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-rules-')));
    const workflow = pluginWorkflow(fake.plugin, { info: FAKE_INFO, offers: new Set(CALLS) });
    await workflow.close(project, 'T');
    await workflow.close(project, 'T', { keep: ['1-a'], drop: ['2-b'] });
    expect(
      fake
        .calls()
        .filter((c) => c.tool === 'close')
        .map((c) => c.args),
    ).toEqual([{ id: 'T' }, { id: 'T', rules: { keep: ['1-a'], drop: ['2-b'] } }]);
  });
});
