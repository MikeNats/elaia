import type { Post } from '../../services/toServer';
import { PickPill, type PillChoice } from '../../components/PickPill';

const MODES: PillChoice<'ask' | 'auto'>[] = [
  {
    id: 'auto',
    label: 'Auto',
    says: 'Agents run commands without asking. The usual forms of git push, rm -r, sudo, curl, wget and npm publish are blocked. This is not a sandbox.',
  },
  { id: 'ask', label: 'Ask', says: 'A card asks you before a command outside your allow list.' },
];

// Ask or Auto, for every chat: the VS Code setting elaia.permissions. Hover says what each means.
export function PermissionsPill({ mode, post }: { mode: 'ask' | 'auto'; post: Post }) {
  return (
    <PickPill
      title={MODES.map((m) => `${m.label}: ${m.says}`).join('\n')}
      items={MODES}
      chosen={mode}
      onPick={(m) => post({ type: 'set-permissions', mode: m })}
    />
  );
}
