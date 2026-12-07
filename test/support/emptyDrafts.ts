import { afterEach } from 'vitest';
import { forgetDrafts } from '@/client/features/write/MessageBox';

// A chat's unsent words outlive its box on purpose; between tests they must not.
afterEach(forgetDrafts);
