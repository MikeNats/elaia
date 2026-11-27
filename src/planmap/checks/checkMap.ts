import { PlanMapSchema, type PlanMap } from '@/shared/planMap/shape';
import { fingerprint } from '../fingerprint';
import { readPlan } from '../readPlan';
import { mapProblems, mapWarnings } from './mapChecks';
import { planFindings, type Findings } from './planChecks';
import { repoProblems, type RepoLook } from './repoChecks';

export interface CheckInput {
  planText: string;
  // The plan file, from the repo's top folder, with / between folders.
  planPath: string;
  repo: RepoLook;
}

// Every check a draft map must pass before it is stored. No AI: the same answer every time.
export function checkMap(draft: unknown, input: CheckInput): Findings & { map: PlanMap | null } {
  const parsed = PlanMapSchema.safeParse(draft);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (i) => `${i.path.join('.') || 'the map'}: ${i.message}`,
    );
    return { map: null, problems, warnings: [] };
  }
  const map = parsed.data;
  const now = { plan: input.planPath, fingerprint: fingerprint(input.planText) };
  const fromPlan = planFindings(map, readPlan(input.planText), now);
  const problems = [...fromPlan.problems, ...mapProblems(map), ...repoProblems(map, input.repo)];
  const warnings = [...fromPlan.warnings, ...mapWarnings(map)];
  return { map: problems.length === 0 ? map : null, problems, warnings };
}
