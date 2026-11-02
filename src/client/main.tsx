import { createRoot } from 'react-dom/client';
import { ElaiaTab } from '@/client/pages/ElaiaTab';
import { Sidebar } from '@/client/pages/Sidebar';
import './styles/styles.css';

// One bundle for the main panel and the sidebar tree; the host says which.
const root = document.getElementById('root');
const page = root?.dataset.mode === 'tree' ? <Sidebar /> : <ElaiaTab />;
if (root) createRoot(root).render(page);
