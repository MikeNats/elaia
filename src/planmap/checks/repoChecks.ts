import type { PlanMap } from '@/shared/planMap/shape';

// What the repo can say about the plan's commit. git answers it; a test may answer it too.
export interface RepoLook {
  isCommit(commit: string): boolean;
  exists(commit: string, file: string): boolean;
}

// Changed and used files are there at the plan's commit; new files are not there yet.
export function repoProblems(map: PlanMap, repo: RepoLook): string[] {
  const { commit } = map.madeFrom;
  if (!repo.isCommit(commit)) return [`madeFrom.commit ${commit} is not a commit in this repo.`];
  const out: string[] = [];
  for (const n of map.nodes) {
    if (n.change === 'outside') continue;
    const there = repo.exists(commit, n.file);
    if (n.change === 'new' && there)
      out.push(`${n.file} is marked new, but it is already in the repo at the plan's commit.`);
    if (n.change !== 'new' && !there)
      out.push(`${n.file} is marked ${n.change}, but it is not in the repo at the plan's commit.`);
  }
  return out;
}
