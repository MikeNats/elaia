import type { App } from '@/app';
import type { ToHost } from '@/shared';

// Inspect's messages, each for one ticket chat. True when the message was one of them.
export async function inspectAction(msg: ToHost, app: App): Promise<boolean> {
  switch (msg.type) {
    case 'inspect':
      await app.inspect({ project: msg.project, thread: msg.ticket }, msg.on);
      return true;
    case 'inspect-control':
      await app.inspectControl({ project: msg.project, thread: msg.ticket }, msg.action);
      return true;
    case 'inspect-comment': {
      const { file, line, text, mode } = msg;
      await app.inspectComment(
        { project: msg.project, thread: msg.ticket },
        { file, line, text, mode },
      );
      return true;
    }
    case 'inspect-retry':
      app.inspectRetry({ project: msg.project, thread: msg.ticket });
      return true;
    default:
      return false;
  }
}
