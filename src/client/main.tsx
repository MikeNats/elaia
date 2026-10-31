import { createRoot } from 'react-dom/client';
import type { ChatRef } from '@/shared';
import { ElaiaTab } from './pages/ElaiaTab';
import { ChatPanel } from './pages/ChatPanel';
import { Sidebar } from './pages/Sidebar';
import './styles/styles.css';
import './styles/parts.css';
import './features/chat/messages.css';
import './features/inspect/inspect.css';

// One bundle for the main panel, a ticket chat panel and the sidebar tree; the host says which.
const root = document.getElementById('root');
const thread = root?.dataset.thread ? (JSON.parse(root.dataset.thread) as ChatRef) : null;
const page = thread ? (
  <ChatPanel threadRef={thread} />
) : root?.dataset.mode === 'tree' ? (
  <Sidebar />
) : (
  <ElaiaTab />
);
if (root) createRoot(root).render(page);
