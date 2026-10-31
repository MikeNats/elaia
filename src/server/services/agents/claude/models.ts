// The models a chat can pick, from the agent in use. Claude takes these aliases with --model;
// "default" leaves the choice to Claude. A `command` agent has no picker.
export const CLAUDE_MODELS = [
  { id: 'default', label: 'Default' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];

export const modelsFor = (agent: string) => (agent === 'claude' ? CLAUDE_MODELS : []);

// How hard Claude thinks, sent with --effort; "default" sends nothing.
export const CLAUDE_EFFORTS = [
  { id: 'default', label: 'Default' },
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'Extra high' },
  { id: 'max', label: 'Max' },
];

export const effortsFor = (agent: string) => (agent === 'claude' ? CLAUDE_EFFORTS : []);

// "claude-opus-5-5" is "Opus 5.5"; a date at the end is dropped. An id it cannot read stays.
export function modelName(id: string): string {
  const parts = id
    .replace(/^claude-/, '')
    .replace(/-\d{8}$/, '')
    .split('-');
  const [family, ...version] = parts;
  if (!id.startsWith('claude-') || !family || !/^[a-z]+$/.test(family)) return id;
  if (!version.every((v) => /^\d+$/.test(v))) return id;
  const name = family[0]?.toUpperCase() + family.slice(1);
  return version.length > 0 ? `${name} ${version.join('.')}` : name;
}
