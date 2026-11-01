import type { LineAction } from './chatLine';

// What the right column's top shows for a chat. A button is not a chat line: it shows when the
// ticket's or epic's state fits, and nothing has to close it.
export interface ChatButtons {
  // Plain lines over the buttons: the plan's goal, why the worktree is gone.
  says: string[];
  // Presses. None while the chat is busy or a coder works.
  buttons: LineAction[];
  // They open something and hold nothing.
  links: LineAction[];
}

export const NO_BUTTONS: ChatButtons = { says: [], buttons: [], links: [] };
