import { describe, expect, it } from 'vitest';
import { commandRunner } from '@/server/services/agents';

describe('command adapter', () => {
  it('runs the shell command with the prompt on stdin', () => {
    const adapter = commandRunner({ command: 'gemini -p', prompt: 'hello' });
    expect(adapter.command).toBe('sh');
    expect(adapter.args).toEqual(['-c', 'gemini -p']);
    expect(adapter.input).toBe('hello');
  });

  it('adds the paths of attached photos to the prompt, one per line', () => {
    const images = ['/store/uploads/a/1-0.png', '/store/uploads/a/1-1.jpg'];
    const adapter = commandRunner({ command: 'x', prompt: 'look', images });
    expect(adapter.input).toBe(
      'look\n\nAttached images:\n/store/uploads/a/1-0.png\n/store/uploads/a/1-1.jpg',
    );
    expect(commandRunner({ command: 'x', prompt: 'look', images: [] }).input).toBe('look');
  });

  it('turns all output into one answer at the end', () => {
    const adapter = commandRunner({ command: 'x', prompt: 'p' });
    expect(adapter.parseLine('line one')).toEqual([]);
    expect(adapter.parseLine('line two')).toEqual([]);
    expect(adapter.finish(0, '')).toEqual([
      { kind: 'text', text: 'line one\nline two' },
      { kind: 'done', sessionId: null, isError: false, tokens: null, denied: [], error: null },
    ]);
  });

  it('reports a failed command with its stderr', () => {
    const [done] = commandRunner({ command: 'x', prompt: 'p' }).finish(2, 'not found');
    expect(done).toMatchObject({
      kind: 'done',
      isError: true,
      error: expect.stringContaining('not found'),
    });
  });
});
