import type { ChatRef } from '@/shared';
import type { Post } from '../../services/toServer';
import { ProjectTree } from './ProjectTree';
import type { ViewState } from '../../store/state';
import { UsageBar } from '../chatBar/UsageBar';

// In its own window the tab has no sidebar, so it shows the tree itself.
export function OwnTree(p: { state: ViewState; select(ref: ChatRef): void; post: Post }) {
  const { snapshot } = p.state;
  return (
    <aside className="column left own-tree">
      <UsageBar usage={snapshot.usage} post={p.post} />
      <ProjectTree
        projects={snapshot.projects}
        selected={p.state.selected}
        attention={snapshot.attention}
        working={Object.keys(snapshot.agents ?? {})}
        post={p.post}
        onSelect={p.select}
      />
    </aside>
  );
}
