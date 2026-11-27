import type { PlanMap } from '@/shared/planMap/shape';

// Size aims: a map over them is saved with a warning, not refused.
export const MAX = { areas: 14, nodes: 40, tasks: 12, steps: 8, checks: 5, line: 120 };
const CHANGES = new Set(['new', 'changed']);

// Problems inside the map itself: ids, places, help and review order. One sentence each.
export function mapProblems(map: PlanMap): string[] {
  return [...idProblems(map), ...placeProblems(map), ...helpProblems(map), ...orderProblems(map)];
}

function twice(ids: string[], what: string): string[] {
  const seen = new Set<string>();
  const again = new Set(ids.filter((id) => seen.size === seen.add(id).size));
  return [...again].map((id) => `${what} id "${id}" is used twice.`);
}

function idProblems(map: PlanMap): string[] {
  return [
    ...twice(
      map.areas.map((a) => a.id),
      'Area',
    ),
    ...twice(
      map.nodes.map((n) => n.id),
      'Node',
    ),
  ];
}

function placeProblems(map: PlanMap): string[] {
  const areas = new Set(map.areas.map((a) => a.id));
  const nodes = new Set(map.nodes.map((n) => n.id));
  const inParts = new Set(map.tasks.flatMap((t) => t.parts.map((p) => p.node)));
  const out: string[] = [];
  for (const n of map.nodes) {
    if (n.change === 'outside' && n.area !== null)
      out.push(`Node "${n.id}" is outside the app, so its area must be null.`);
    if (n.change !== 'outside' && (n.area === null || !areas.has(n.area)))
      out.push(`Node "${n.id}" has no area, or an area the map does not have.`);
    if (CHANGES.has(n.change) && !inParts.has(n.id))
      out.push(`Node "${n.id}" (${n.file}) is new or changed, but no task part points at it.`);
  }
  for (const l of map.links)
    for (const end of [l.from, l.to])
      if (!nodes.has(end))
        out.push(`Link "${l.words}" points at node "${end}", which the map does not have.`);
  for (const t of map.tasks)
    for (const p of t.parts)
      if (!nodes.has(p.node))
        out.push(
          `Task ${t.n}, part "${p.name}" points at node "${p.node}", which the map does not have.`,
        );
  return out;
}

function helpProblems(map: PlanMap): string[] {
  const nodes = new Set(map.nodes.map((n) => n.id));
  const out: string[] = [];
  for (const n of map.nodes)
    if (CHANGES.has(n.change) && !Object.hasOwn(map.help, n.id))
      out.push(`Node "${n.id}" (${n.file}) is new or changed, but has no help.`);
  for (const id of Object.keys(map.help))
    if (!nodes.has(id)) out.push(`Help "${id}" is for a node the map does not have.`);
  return out;
}

// A person reads the caller before what it calls: a link from a later task into an earlier one
// means the tasks are in the wrong order. A node in two tasks counts from its first task as a
// caller, and from its last task as what is called.
function orderProblems(map: PlanMap): string[] {
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  map.tasks.forEach((t, i) =>
    t.parts.forEach((p) => {
      if (!first.has(p.node)) first.set(p.node, i);
      last.set(p.node, i);
    }),
  );
  const out: string[] = [];
  for (const link of map.links) {
    const from = first.get(link.from);
    const to = last.get(link.to);
    const a = from === undefined ? undefined : map.tasks[from];
    const b = to === undefined ? undefined : map.tasks[to];
    if (!a || !b || from === undefined || to === undefined || to >= from) continue;
    const words = link.words || 'links to';
    out.push(
      `Review order: in task ${a.n}, "${link.from}" ${words} "${link.to}" in task ${b.n}, so task ${a.n} must come before task ${b.n}.`,
    );
  }
  return out;
}

// A map over a size aim is hard to read, but still right: the person who signs off decides.
export function mapWarnings(map: PlanMap): string[] {
  const out: string[] = [];
  const count = (n: number, max: number, what: string) => {
    if (n > max) out.push(`${n} ${what}: at most ${max}. Group them, or split the ticket.`);
  };
  count(map.areas.length, MAX.areas, 'areas');
  count(map.nodes.length, MAX.nodes, 'nodes');
  count(map.tasks.length, MAX.tasks, 'tasks');
  for (const [id, h] of Object.entries(map.help)) {
    if (h.steps.length > MAX.steps)
      out.push(`Help "${id}" has ${h.steps.length} steps: at most ${MAX.steps}.`);
    if (h.check.length > MAX.checks)
      out.push(`Help "${id}" has ${h.check.length} checks: at most ${MAX.checks}.`);
  }
  const cards = map.tasks.flatMap((t) => [
    t.title,
    t.why,
    ...t.parts.flatMap((p) => [p.name, p.what]),
  ]);
  for (const line of [...cards, ...map.nodes.map((n) => n.role)])
    if (line.length > MAX.line)
      out.push(`"${line.slice(0, 40)}…" has ${line.length} characters: at most ${MAX.line}.`);
  return out;
}
