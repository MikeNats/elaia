import type { InspectView, ThreadEntry, ThreadRef, Ticket } from '@/shared';
import type { Post } from './host';
import { InspectBar } from './InspectBar';
import { InspectDiff } from './InspectDiff';
import { HeightHandle, Tabs, useHeight } from './InspectParts';
import { answerOf, type InspectAction, type InspectNav } from './useInspect';

// Inspect's live code, over the chat: the buttons, the changed files, and one file's diff.
// Back shows a saved moment instead, with its note.
export function InspectCode(p: {
  view: InspectView;
  nav: InspectNav;
  builder: Ticket['builder'];
  entries: ThreadEntry[];
  threadRef: ThreadRef;
  control(action: InspectAction): void;
  post: Post;
}) {
  const { view, nav } = p;
  const height = useHeight();
  const moment = nav.at === null ? null : view.moments[nav.at];
  const files = moment ? moment.files : view.files;
  const latest = moment ? null : view.latest;
  const file =
    files.find((f) => f.path === nav.file) ?? files.find((f) => f.path === latest) ?? files[0];
  const send = (line: number, text: string, mode: 'ask' | 'tell') =>
    file &&
    p.post({
      type: 'inspect-comment',
      project: p.threadRef.project,
      ticket: p.threadRef.thread,
      file: file.path,
      line,
      text,
      mode,
    });
  return (
    <section className="inspect" style={{ height: height.px }}>
      <InspectBar view={view} nav={nav} builder={p.builder} control={p.control} />
      {moment && (
        <div className="inspect-moment">
          <b>{moment.label}</b>
          {moment.note && <div className="inspect-note">{moment.note}</div>}
        </div>
      )}
      <Tabs files={files} shown={file?.path} latest={latest} pick={nav.setFile} />
      <div className="inspect-code">
        {file ? (
          <InspectDiff
            file={file}
            comments={view.comments}
            answer={(said) => answerOf(p.entries, said)}
            canTell={view.can.pause}
            send={send}
          />
        ) : (
          <p className="muted">No changes yet. The code shows here as the coder writes it.</p>
        )}
      </div>
      <HeightHandle height={height} />
    </section>
  );
}
