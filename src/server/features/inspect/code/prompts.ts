import type { InspectFile, InspectMap } from '@/shared';

// What every note and answer must be like. The person is learning this codebase and business.
const STYLE = [
  'You are Inspect. A person follows a coder agent at work, to learn this codebase and its business.',
  'Rules for what you write:',
  '- At most 4 short lines. Simple English. Short sentences. No walls of text.',
  '- A technical term gets a plain meaning the first time you use it.',
  '- Never invent a business reason. If the plan, spec and code do not say why, say so and ask.',
  '- Technical-only work (infrastructure, tooling, a refactor): no business line at all.',
  '- Do not edit files or run anything that changes them. Read files only if you must.',
];

const DIFF_LINES = 120;
const LOG_CHARS = 4000;

const steps = (map: InspectMap | null) =>
  map ? map.steps.map((s, i) => `${i + 1}. ${s.title}`).join('\n') : '(no map yet)';

// The changed lines of a few files, short enough for a prompt.
export function diffText(files: InspectFile[], max = DIFF_LINES): string {
  const out: string[] = [];
  for (const f of files) {
    out.push(`--- ${f.path}`);
    for (const l of f.lines) {
      if (out.length >= max) return [...out, '(more left out)'].join('\n');
      const mark = l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : l.kind === 'gap' ? '@@' : ' ';
      out.push(`${mark}${l.text}`);
    }
  }
  return out.join('\n');
}

// The note for a key moment: what the coder does now, and why.
export function notePrompt(o: {
  label: string;
  files: InspectFile[];
  map: InspectMap | null;
  coderSaid: string;
}): string {
  return [
    ...STYLE,
    '',
    'Write a short note about this key moment, in this shape:',
    'Step N/M — Now: <what the coder does>   (N: the plan step it is on; leave "Step" out if unsure)',
    'Why (business): <one line>   (only when there is a business reason)',
    'Why (code): <one line>',
    '<one short question that makes the person think>   (optional)',
    '',
    `The plan's steps:\n${steps(o.map)}`,
    '',
    `The moment: ${o.label}`,
    '',
    `What changed:\n${diffText(o.files)}`,
    ...(o.coderSaid ? ['', `What the coder said:\n${o.coderSaid.slice(-LOG_CHARS)}`] : []),
  ].join('\n');
}

// Your question about one line of code.
export function askPrompt(o: { file: string; line: number; code: string; text: string }) {
  return [
    ...STYLE,
    '',
    `The person asks about ${o.file}, line ${o.line}:`,
    o.code,
    '',
    `Their question: ${o.text}`,
    'Answer it: what this code does, and why (technical, and business if there is a reason).',
  ].join('\n');
}

// The map, made once from the spec and plan. JSON only, so Elaia can read it.
export function mapPrompt(spec: string, plan: string): string {
  return [
    "Read this ticket's spec and plan. Reply with JSON only, no other text:",
    '{"feature": "...", "business": "..." or null, "steps": [{"title": "...", "business": "..." or null, "code": "..."}]}',
    'feature: the feature in a few words. business: why the business wants it, in one short line.',
    "steps: the plan's steps in order (3 to 8). title: a few words. business: one short line, or",
    'null. code: one short line on what changes in the code.',
    'Simple English. Never invent a business reason: use null when the spec and plan do not say.',
    '',
    `SPEC:\n${spec.slice(0, 30_000) || '(none)'}`,
    '',
    `PLAN:\n${plan.slice(0, 30_000) || '(none)'}`,
  ].join('\n');
}
