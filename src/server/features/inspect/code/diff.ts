import type { InspectFile, InspectLine } from '@/shared';

// A long diff keeps its start: the page stays quick, and the note gets enough to read.
export const MAX_LINES = 400;

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;

// `git diff` output, one file at a time, as lines the page can show.
export function parseDiff(text: string): InspectFile[] {
  const files: InspectFile[] = [];
  let file: InspectFile | null = null;
  let n = 0;
  // Header lines come before a file's first hunk; after it, + and - are code.
  let body = false;
  const push = (line: InspectLine) => {
    if (!file) return;
    if (file.lines.length >= MAX_LINES) file.cut = true;
    else file.lines.push(line);
  };
  for (const raw of text.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      file = { path: pathOfHeader(raw), lines: [] };
      files.push(file);
      body = false;
      continue;
    }
    if (!file) continue;
    const hunk = HUNK.exec(raw);
    if (hunk) {
      body = true;
      n = Number(hunk[1]);
      push({ kind: 'gap', text: hunk[2]?.trim() || '…' });
    } else if (!body) {
      if (raw.startsWith('+++ b/')) file.path = raw.slice(6);
      if (raw.startsWith('Binary files ')) push({ kind: 'gap', text: '(a binary file)' });
    } else if (raw.startsWith('+')) push({ kind: 'add', text: raw.slice(1), n: n++ });
    else if (raw.startsWith('-')) push({ kind: 'del', text: raw.slice(1) });
    else if (raw.startsWith(' ')) push({ kind: 'same', text: raw.slice(1), n: n++ });
  }
  return files;
}

// "diff --git a/x b/y": the new name. Replaced by the +++ line when the file has one.
function pathOfHeader(line: string): string {
  const at = line.lastIndexOf(' b/');
  return at >= 0 ? line.slice(at + 3) : line.slice('diff --git '.length);
}

// A new file git does not track yet: every line is added.
export function addedFile(path: string, text: string): InspectFile {
  if (text.includes('\0')) return { path, lines: [{ kind: 'gap', text: '(a binary file)' }] };
  const all = text.split('\n');
  if (all.at(-1) === '') all.pop();
  const lines = all
    .slice(0, MAX_LINES)
    .map((t, i): InspectLine => ({ kind: 'add', text: t, n: i + 1 }));
  return all.length > MAX_LINES ? { path, lines, cut: true } : { path, lines };
}
