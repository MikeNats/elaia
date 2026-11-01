import { createRoot } from 'react-dom/client';
import { ElaiaTab } from './pages/ElaiaTab';
import { Sidebar } from './pages/Sidebar';
import './styles/styles.css';
import './styles/parts.css';
import './features/chat/messages.css';

// One bundle for the main panel and the sidebar tree; the host says which.
const root = document.getElementById('root');
const page = root?.dataset.mode === 'tree' ? <Sidebar /> : <ElaiaTab />;
if (root) createRoot(root).render(page);
