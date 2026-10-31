import type { ToHost } from '@/shared';
import type { MessageContext } from './fromClient';

// The tool, plugin, setup and trust cards' buttons in a project's main chat. False: not one
// of those.
export async function setupAction(msg: ToHost, ctx: MessageContext): Promise<boolean> {
  const { app } = ctx;
  switch (msg.type) {
    case 'setup':
      await app.setup(msg.project);
      break;
    case 'skip-setup':
      app.skipSetup(msg.project);
      return true;
    case 'trust':
      await app.trust(msg.project, msg.hash, msg.thread);
      break;
    case 'not-trust':
      app.notNowTrust(msg.project, msg.thread);
      return true;
    case 'setup-step':
      await app.setupStep(msg.project, msg.step, msg.choice);
      break;
    case 'use-tool':
      await app.useTool(msg.project, msg.tool);
      break;
    case 'pick-tool':
      await app.pickTool(msg.project);
      return true;
    case 'use-default':
      await app.useDefault(msg.project);
      break;
    case 'run-plugin':
      await app.runPlugin(msg.project, msg.id);
      break;
    case 'not-run-plugin':
      app.notRunPlugin(msg.project, msg.id);
      return true;
    default:
      return false;
  }
  ctx.projectsChanged();
  return true;
}
