import type { AgentAdapter } from './types';
import { failed } from './types';

// Any agent CLI that reads a prompt on stdin and prints an answer — the same
// contract workflow tools use for their own agents. No sessions, so the caller replays context.
// Photos reach it as file paths under the prompt.
export function commandAdapter({
  command,
  prompt,
  images = [],
}: {
  command: string;
  prompt: string;
  images?: string[];
}): AgentAdapter {
  const lines: string[] = [];
  const attached = images.length > 0 ? `\n\nAttached images:\n${images.join('\n')}` : '';
  return {
    command: 'sh',
    args: ['-c', command],
    input: prompt + attached,
    parseLine(line) {
      lines.push(line);
      return [];
    },
    finish(exitCode, stderr) {
      const text = lines.join('\n').trim();
      if (exitCode !== 0)
        return [
          ...(text ? [{ kind: 'text' as const, text }] : []),
          failed(exitCode, stderr, command),
        ];
      return [
        { kind: 'text', text: text || '(no output)' },
        { kind: 'done', sessionId: null, isError: false, tokens: null, denied: [], error: null },
      ];
    },
  };
}
