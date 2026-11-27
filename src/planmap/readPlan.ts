// What the checks need from a plan: its task headings and the files it creates or changes.
export interface PlanFacts {
  tasks: { n: number; title: string }[];
  files: string[];
}

const TASK = /^#{2,3} Task (\d+):\s*(.+?)\s*$/;
// "- Create: `path`" or "- Modify: `path:12-30` (words)".
const FILE = /^\s*-\s*(?:Create|Modify):\s*`([^`]+)`/;
const LINES = /:\d+(?:-\d+)?$/;
// Test files are the coder's proof, not the change a person reviews on the map.
const TEST_FILE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/;

// A code block in a plan may show a plan: its lines are examples, not this plan's own.
const FENCE = /^\s*(```|~~~)/;

export function readPlan(text: string): PlanFacts {
  const tasks: PlanFacts['tasks'] = [];
  const files = new Set<string>();
  let fenced = false;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced || FENCE.test(line)) continue;
    const task = TASK.exec(line);
    if (task?.[1] && task[2]) tasks.push({ n: Number(task[1]), title: task[2] });
    const file = FILE.exec(line)?.[1]?.trim().replace(LINES, '');
    if (file && !TEST_FILE.test(file)) files.add(file);
  }
  return { tasks, files: [...files] };
}
