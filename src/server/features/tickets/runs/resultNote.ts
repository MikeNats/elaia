import type { ChatLine, ChatRef } from '@/shared';
import type { CommandResult } from '@/server/services/tools';
import { addLines } from '../../chats/addLines';
import type { AppState } from '../../../store/types';

// One line you see; the command's own output as a text box: in the details when it worked,
// shown when it failed.
export function resultNote(
  app: AppState,
  ref: ChatRef,
  ok: string,
  failed: string,
  result: CommandResult,
) {
  const worked = result.code === 0;
  const tail = (result.stdout + result.stderr).trim().split('\n').slice(-12).join('\n');
  const line = (kind: ChatLine['kind'], text: string, shown: boolean): ChatLine => ({
    at: app.deps.now(),
    kind,
    text,
    shown,
    source: 'tool',
  });
  addLines(app, ref, [
    line(worked ? 'progress' : 'error', worked ? ok : failed, true),
    ...(tail ? [line('progress', `\`\`\`text\n${tail}\n\`\`\``, !worked)] : []),
  ]);
}
