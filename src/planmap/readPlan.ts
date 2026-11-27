// What the checks need from a plan: its task headings and the files it names.
// files: the files the map must have. allowed: every file the map may have.
export interface PlanFacts {
  tasks: { n: number; title: string }[];
  files: string[];
  allowed: string[];
}

const TASK = /^#{2,3} Task (\d+):\s*(.+?)\s*$/;
// "- Create: `path`" or "- Modify: `path:12-30` (words)": the first file is the one the map needs.
const FILE = /^\s*-\s*(?:Create|Modify):\s*`([^`]+)`/;
// Any file line, with the words after the colon: it may name several files.
const NAMED = /^\s*-\s*(?:Create|Modify|Test):(.*)$/;
const TICKS = /`([^`]+)`/g;
const LINES = /:\d+(?:-\d+)?$/;
// Test files are the coder's proof, not the change a person reviews on the map.
const TEST_FILE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/;

// A code block in a plan may show a plan: its lines are examples, not this plan's own.
const FENCE = /^\s*(```|~~~)/;

const clean = (token: string): string => token.trim().replace(LINES, '');

export function readPlan(text: string): PlanFacts {
  const tasks: PlanFacts['tasks'] = [];
  const files = new Set<string>();
  const allowed = new Set<string>();
  let fenced = false;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced || FENCE.test(line)) continue;
    const task = TASK.exec(line);
    if (task?.[1] && task[2]) tasks.push({ n: Number(task[1]), title: task[2] });
    const first = FILE.exec(line)?.[1];
    if (first && !TEST_FILE.test(clean(first))) files.add(clean(first));
    for (const token of (NAMED.exec(line)?.[1] ?? '').matchAll(TICKS))
      if (token[1]) allowed.add(clean(token[1]));
  }
  return { tasks, files: [...files], allowed: [...allowed] };
}
