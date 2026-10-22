import { Fragment, useState } from 'react';
import type { InspectComment, InspectFile } from '@/shared';
import { LineComments } from './InspectLine';

const MARK = { add: '+', del: '-', same: ' ', gap: '' } as const;

// One file's diff. A click on a line number opens a comment box under that line.
export function InspectDiff(p: {
  file: InspectFile;
  comments: InspectComment[];
  answer(said: string | undefined): string | null;
  canTell: boolean;
  send(line: number, text: string, mode: 'ask' | 'tell'): void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const mine = p.comments.filter((c) => c.file === p.file.path);
  return (
    <table className="diff">
      <tbody>
        {p.file.lines.map((l, i) => {
          const here = l.n === undefined ? [] : mine.filter((c) => c.line === l.n);
          const boxed = l.n !== undefined && open === l.n;
          return (
            <Fragment key={i}>
              <tr className={`diff-${l.kind}`}>
                <td
                  className={l.n === undefined ? 'diff-n' : 'diff-n can-comment'}
                  title={l.n === undefined ? undefined : 'Comment on this line'}
                  onClick={() => l.n !== undefined && setOpen(open === l.n ? null : l.n)}
                >
                  {l.n ?? ''}
                </td>
                <td className="diff-mark">{MARK[l.kind]}</td>
                <td className="diff-text">{l.text}</td>
              </tr>
              {(here.length > 0 || boxed) && (
                <tr className="diff-comments">
                  <td colSpan={3}>
                    <LineComments
                      comments={here}
                      answer={p.answer}
                      open={boxed}
                      canTell={p.canTell}
                      send={(text, mode) => p.send(l.n ?? 0, text, mode)}
                      close={() => setOpen(null)}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
        {p.file.cut && (
          <tr>
            <td colSpan={3} className="muted">
              … the rest is left out (too long)
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
