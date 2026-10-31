import { describe, expect, it } from 'vitest';
import { CLAUDE_EFFORTS, effortsFor, modelName, modelsFor } from '@/server/services/agents';

describe('models and efforts', () => {
  it('names a model id the way people say it', () => {
    expect(modelName('claude-opus-5-5')).toBe('Opus 5.5');
    expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
    expect(modelName('claude-sonnet-4-6')).toBe('Sonnet 4.6');
    expect(modelName('claude-opus-4')).toBe('Opus 4');
  });

  it('keeps an id it cannot read as it is', () => {
    expect(modelName('gpt-5')).toBe('gpt-5');
    expect(modelName('claude-')).toBe('claude-');
    expect(modelName('')).toBe('');
  });

  it('gives Claude six efforts, and a command agent none', () => {
    expect(CLAUDE_EFFORTS.map((e) => `${e.id}:${e.label}`)).toEqual([
      'default:Default',
      'low:Low',
      'medium:Medium',
      'high:High',
      'xhigh:Extra high',
      'max:Max',
    ]);
    expect(effortsFor('claude')).toBe(CLAUDE_EFFORTS);
    expect(effortsFor('command')).toEqual([]);
    expect(modelsFor('command')).toEqual([]);
  });
});
