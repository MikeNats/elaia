import type { PlanMap } from '@/shared/planMap/shape';
import type { PlanFacts } from '../readPlan';

export interface Findings {
  problems: string[];
  warnings: string[];
}

// Does the map match this version of the plan: the same file, the same text, tasks and files?
export function planFindings(
  map: PlanMap,
  plan: PlanFacts,
  now: { plan: string; fingerprint: string },
): Findings {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (map.madeFrom.plan !== now.plan)
    problems.push(`madeFrom.plan is "${map.madeFrom.plan}", but this plan is "${now.plan}".`);
  if (map.madeFrom.fingerprint !== now.fingerprint)
    problems.push(
      `The map was made from another version of the plan (fingerprint ${map.madeFrom.fingerprint}; the plan is now ${now.fingerprint}). Make it again.`,
    );
  if (plan.tasks.length === 0)
    warnings.push('The plan has no "## Task N:" headings, so the tasks were not checked.');
  else problems.push(...taskProblems(map, plan));
  if (plan.files.length === 0)
    warnings.push(
      'The plan has no "- Create:" or "- Modify:" lines, so the files were not checked.',
    );
  else problems.push(...fileProblems(map, plan));
  return { problems, warnings };
}

function taskProblems(map: PlanMap, plan: PlanFacts): string[] {
  const inMap = map.tasks.map((t) => t.n);
  const inPlan = new Set(plan.tasks.map((t) => t.n));
  return [
    ...plan.tasks
      .filter((t) => !inMap.includes(t.n))
      .map((t) => `Task ${t.n} "${t.title}" is in the plan, but not in the map.`),
    ...inMap
      .filter((n) => !inPlan.has(n))
      .map((n) => `Task ${n} is in the map, but not in the plan.`),
    ...inMap.filter((n, i) => inMap.indexOf(n) !== i).map((n) => `Task ${n} is in the map twice.`),
  ];
}

// A node file is fine when the plan names it: whole, or as the end of its path (a short form).
function planNames(plan: PlanFacts, file: string): boolean {
  return (
    plan.files.includes(file) || plan.allowed.some((a) => file === a || file.endsWith(`/${a}`))
  );
}

function fileProblems(map: PlanMap, plan: PlanFacts): string[] {
  const changed = new Set(
    map.nodes.filter((n) => n.change === 'new' || n.change === 'changed').map((n) => n.file),
  );
  return [
    ...plan.files
      .filter((f) => !changed.has(f))
      .map((f) => `The plan creates or changes ${f}, but no new or changed node has it.`),
    ...[...changed]
      .filter((f) => !planNames(plan, f))
      .map((f) => `${f} is a new or changed node, but the plan does not create or change it.`),
  ];
}
