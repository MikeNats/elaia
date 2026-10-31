import { describe, expect, it } from 'vitest';
import { CALLS, DescribeSchema } from '@/server/services/tools/calls';
import { pluginWorkflow } from '@/server/services/tools/plugin';
import { FAKE_INFO } from '../../../../../support/fakePlugin';

// A plugin that is not there: nothing here calls it.
const nowhere = { id: 'faketool', command: '/nowhere/plugin', args: [], env: {} };

describe('the commands that end a ticket', () => {
  it('come from describe', () => {
    const workflow = pluginWorkflow(nowhere, { info: FAKE_INFO, offers: new Set(CALLS) });
    expect(workflow.closeDenied).toEqual(['Bash(faketool close *)', 'Bash(faketool cancel *)']);
  });

  it('an older plugin that names none blocks none', () => {
    const older: Partial<typeof FAKE_INFO.blocked> = { ...FAKE_INFO.blocked };
    delete older.closing;
    const info = DescribeSchema.parse({ ...FAKE_INFO, id: 'faketool', blocked: older });
    expect(info.blocked.closing).toEqual([]);
  });
});
