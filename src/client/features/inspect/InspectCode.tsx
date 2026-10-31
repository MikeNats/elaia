import type { InspectView, ChatRef } from '@/shared';
import type { Post } from '../../services/toServer';
import { InspectBar } from './InspectBar';
import { InspectDiff } from './InspectDiff';
import { HeightHandle, Tabs, useHeight } from '../../components/Tabs';
import type { InspectAction, InspectNav } from './useInspect';

// Inspect's live code, over the chat: the buttons, the changed files, and one file's diff.
// Back shows a saved moment instead, with its note.
export function InspectCode(p: {
  view: InspectView;
  nav: InspectNav;
  threadRef: ChatRef;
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
  const send = (line: number, text: string) =>
    file &&
    p.post({
      type: 'inspect-comment',
      project: p.threadRef.project,
      ticket: p.threadRef.thread,
      file: file.path,
      line,
      text,
    });
  return (
    <section className="inspect" style={{ height: height.px }}>
      <InspectBar view={view} nav={nav} control={p.control} />
      {moment && (
        <div className="inspect-moment">
          <b>{moment.label}</b>
          {moment.note && <div className="inspect-note">{moment.note}</div>}
        </div>
      )}
      <Tabs files={files} shown={file?.path} latest={latest} pick={nav.setFile} />
      <div className="inspect-code">
        {file ? (
          <InspectDiff file={file} comments={view.comments} send={send} />
        ) : (
          <p className="muted">No changes yet. The code shows here as the coder writes it.</p>
        )}
      </div>
      <HeightHandle height={height} />
    </section>
  );
}
