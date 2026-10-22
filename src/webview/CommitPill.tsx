import type { CommitChoice, ThreadRef } from '@/shared';
import type { Post } from './host';
import { PickPill, type PillChoice } from './PickPill';

const CHOICES: PillChoice<CommitChoice>[] = [
  { id: 'commit', label: 'Commit', says: 'The agent may commit.' },
  { id: 'no-commit', label: 'No commit', says: 'The agent may not commit.' },
];

// May this chat's agent commit? With No commit, Commit all now runs one turn that commits.
export function CommitPill(p: { threadRef: ThreadRef; commit: CommitChoice; post: Post }) {
  return (
    <>
      <PickPill
        title="Commits in this chat"
        items={CHOICES}
        chosen={p.commit}
        onPick={(commit) => p.post({ type: 'set-commit', ...p.threadRef, commit })}
      />
      {p.commit === 'no-commit' && (
        <button
          className="link bar-link"
          onClick={() => p.post({ type: 'commit-now', ...p.threadRef })}
        >
          Commit all now
        </button>
      )}
    </>
  );
}
