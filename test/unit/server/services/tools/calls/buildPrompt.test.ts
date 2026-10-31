import { describe, expect, it } from 'vitest';
import { CALLS, DescribeSchema } from '@/server/services/tools/calls';
import { pluginWorkflow } from '@/server/services/tools/plugin';
import { FAKE_INFO } from '../../../../../support/fakePlugin';

// A plugin that is not there: a call that got through would fail with "was not found".
const nowhere = { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} };

describe('Build, as the plugin gives it', () => {
  it('a plugin that offers no Build words gives none, and nothing is run', async () => {
    const offers = new Set<string>(CALLS.filter((c) => c !== 'build-prompt'));
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers });
    await expect(workflow.buildPrompt('/p', 'T')).resolves.toBe('');
  });

  it('takes the commands only a Build turn may run from describe', () => {
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers: new Set(CALLS) });
    expect(workflow.buildOnly).toEqual(['Bash(faketool build *)']);
  });

  it('an older plugin that names no Build commands blocks none', () => {
    const older: Partial<typeof FAKE_INFO.blocked> = { ...FAKE_INFO.blocked };
    delete older.building;
    const info = DescribeSchema.parse({ ...FAKE_INFO, id: 'faketool', blocked: older });
    expect(info.blocked.building).toEqual([]);
  });
});
