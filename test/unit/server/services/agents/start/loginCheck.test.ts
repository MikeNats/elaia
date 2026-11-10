import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loggedIn } from '@/server/services/agents/start/loginCheck';

// A fake `claude` that prints this for `claude auth status` and exits with this code.
function fakeClaude(stdout: string, code: number): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-login-')), 'claude');
  writeFileSync(file, `#!/bin/sh\ncat <<'EOF'\n${stdout}\nEOF\nexit ${code}\n`);
  chmodSync(file, 0o755);
  return file;
}

// The fake `copilot --acp` of the chat tests.
const FAKE_COPILOT = path.resolve('test/fixtures/fake-acp-agent.mjs');
chmodSync(FAKE_COPILOT, 0o755);

describe('is the agent logged in?', { timeout: 20_000 }, () => {
  afterEach(() => vi.unstubAllEnvs());

  it('Claude: what `claude auth status` says', async () => {
    const yes = fakeClaude('{"loggedIn": true, "apiProvider": "firstParty"}', 0);
    const no = fakeClaude('{"loggedIn": false, "apiProvider": "firstParty"}', 1);
    expect(await loggedIn('claude', { claudePath: yes })).toBe(true);
    expect(await loggedIn('claude', { claudePath: no })).toBe(false);
  });

  // Not sure: the chat runs, as before, and shows the agent's own error.
  it('Claude: an answer it cannot read, or a cloud provider, counts as logged in', async () => {
    const odd = fakeClaude('error: unknown command auth', 1);
    const cloud = fakeClaude('{"loggedIn": false, "apiProvider": "bedrock"}', 1);
    expect(await loggedIn('claude', { claudePath: odd })).toBe(true);
    expect(await loggedIn('claude', { claudePath: cloud })).toBe(true);
  });

  it('Copilot: a new session it opens', async () => {
    expect(await loggedIn('copilot', { claudePath: 'claude', copilotPath: FAKE_COPILOT })).toBe(
      true,
    );
  });

  it('Copilot: a new session it refuses with "authentication required"', async () => {
    vi.stubEnv('FAKE_ACP_AUTH', 'required');
    expect(await loggedIn('copilot', { claudePath: 'claude', copilotPath: FAKE_COPILOT })).toBe(
      false,
    );
  });
});
