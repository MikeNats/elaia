import { InspectMapSchema, type InspectFile, type InspectMap } from '@/shared';

// The map from the agent's reply: the first {...} in it. Null when it is not a valid map.
export function readMap(reply: string): InspectMap | null {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = InspectMapSchema.safeParse(JSON.parse(reply.slice(start, end + 1)));
    return parsed.success && parsed.data.steps.length > 0 ? parsed.data : null;
  } catch {
    return null;
  }
}

// "Step 2/4 — Now: ..." : the step a note names (1 = the first), or null.
export function stepOf(note: string): number | null {
  const n = Number(/Step\s+(\d+)\s*\//i.exec(note)?.[1] ?? NaN);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// The code around a line of a changed file, for a question about it.
export function codeAround(file: InspectFile, line: number, room = 6): string {
  const at = file.lines.findIndex((l) => l.n === line);
  const from = Math.max(0, (at < 0 ? 0 : at) - room);
  return file.lines
    .slice(from, from + room * 2 + 1)
    .map((l) => `${l.n ?? ''}${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '} ${l.text}`)
    .join('\n');
}
