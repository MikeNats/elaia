import { describe, expect, it } from 'vitest';
import { CALLS } from '@/server/services/tools/calls';
import { pluginWorkflow } from '@/server/services/tools/plugin';
import { FAKE_INFO } from '../../../../../support/fakePlugin';

// A plugin that is not there: a call that got through would fail with "was not found".
const nowhere = { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} };
const GONE = ['pause', 'resume', 'live-log'];

describe('Inspect needs nothing from the workflow tool', () => {
  it('the contract has no pause, resume or live log', () => {
    for (const call of GONE) expect(CALLS as readonly string[]).not.toContain(call);
  });

  it('a plugin that still offers them: Elaia has no way to call them', () => {
    const offers = new Set<string>([...CALLS, ...GONE]);
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers });
    for (const name of ['pause', 'resume', 'liveLog', 'inspectCan'])
      expect(name in workflow).toBe(false);
  });
});
