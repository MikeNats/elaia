import type { App } from '@/server/app';
import type { ToHost } from '@/shared';

// An epic card's buttons: cut the tickets after the brainstorm, or approve the cut. False: not
// one of those.
export async function epicAction(msg: ToHost, app: App): Promise<boolean> {
  switch (msg.type) {
    case 'cut-epic':
      await app.cutTickets(msg.project, msg.slug);
      return true;
    case 'approve-epic':
      await app.approveEpic(msg.project, msg.epic, msg.approval, msg.plan);
      return true;
    default:
      return false;
  }
}
