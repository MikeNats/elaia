import { MAIN_CHAT, type Attention, type ProjectState, type ChatRef } from '@/shared';
import mainChat from '../../../../media/icon-main-chat.svg';
import { maskOf } from '../../components/icons/EpicIcon';
import { EpicTickets } from './EpicTickets';
import type { Post } from '../../services/toServer';
import { Row } from './TreeRow';

// A project's main chat: the Elaia tree from media/icon-main-chat.svg, in the text colour.
const MainChat = () => (
  <span
    className="mask-icon tree-logo"
    style={maskOf(mainChat)}
    role="img"
    aria-label="main chat"
  />
);

interface TreeProps {
  projects: ProjectState[];
  selected: ChatRef | null;
  attention?: Record<string, Attention>;
  working?: string[];
  post: Post;
  onSelect(ref: ChatRef): void;
}

function ProjectNode({
  project,
  ...rest
}: Omit<TreeProps, 'projects'> & { project: ProjectState }) {
  return (
    <div className="tree-project">
      <div className="tree-project-header">
        <span className="tree-project-name">{project.name}</span>
        <button
          className="link tree-remove"
          title="Remove from Elaia"
          onClick={() => rest.post({ type: 'remove-project', project: project.path })}
        >
          ×
        </button>
      </div>
      {project.error && <p className="tree-error">{project.error}</p>}
      <Row
        {...rest}
        refValue={{ project: project.path, thread: MAIN_CHAT }}
        icon={<MainChat />}
        label="Project chat"
        title="project chat"
      />
      <EpicTickets project={project} {...rest} />
    </div>
  );
}

export function ProjectTree({ projects, ...rest }: TreeProps) {
  return (
    <nav className="tree">
      {projects.length === 0 && <p className="muted">No projects yet.</p>}
      {projects.map((project) => (
        <ProjectNode key={project.path} project={project} {...rest} />
      ))}
      <button className="link tree-add" onClick={() => rest.post({ type: 'add-project' })}>
        + Add project
      </button>
    </nav>
  );
}
