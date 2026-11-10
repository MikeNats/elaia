import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { effortsOf, modelsOf } from '@/server/services/agents/acp/start/copilotChoices';

// Real output of Copilot CLI 1.0.105 (`copilot help config`, `copilot --help`), cut short.
const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../../../../fixtures/copilot/${name}`, import.meta.url)),
    'utf8',
  );

describe("Copilot's own model and effort lists", () => {
  it('reads every model of the model setting, and no line of the next setting', () => {
    const models = modelsOf(fixture('help-config.txt'));
    expect(models[0]).toEqual({ id: 'default', label: 'Default' });
    expect(models.map((m) => m.id)).toContain('claude-opus-5.5');
    expect(models.map((m) => m.id)).toContain('gpt-5.5');
    expect(models.at(-1)?.id).toBe('kimi-k3');
    expect(models).toHaveLength(32);
  });

  it('reads the effort levels', () => {
    expect(effortsOf(fixture('help.txt')).map((e) => e.id)).toEqual([
      'default',
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  // A changed help text shows no list, not a guessed one.
  it('no list when the text is not what it knows', () => {
    expect(modelsOf('something else')).toEqual([]);
    expect(effortsOf('')).toEqual([]);
  });
});
