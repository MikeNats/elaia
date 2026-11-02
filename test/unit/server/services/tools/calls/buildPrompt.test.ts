import { describe, expect, it } from 'vitest';
import { CALLS } from '@/server/services/workflow/pluginCalls';
import { pluginWorkflow } from '@/server/services/workflow/pluginWorkflow';
import { FAKE_INFO } from '../../../../../support/fakePlugin';

// A plugin that is not there: a call that got through would fail with "was not found".
const nowhere = { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} };

describe('Build, as the plugin gives it', () => {
  it('a plugin that offers no Build words gives none, and nothing is run', async () => {
    const offers = new Set<string>(CALLS.filter((c) => c !== 'build-prompt'));
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers });
    await expect(workflow.buildPrompt('/p', 'T')).resolves.toBe('');
  });
});
