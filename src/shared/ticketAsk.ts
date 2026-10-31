import { z } from 'zod';
import { isSafeName } from './chatLine';

// The tool stopped and asks you something, with its own answers. Ids go into a button value as
// "<ask>:<choice>", so they are safe names (no colon).
const AskId = z.string().refine(isSafeName, 'not a safe id');
export const TicketAskSchema = z.object({
  id: AskId,
  text: z.string().min(1),
  choices: z
    .array(z.object({ id: AskId, label: z.string().min(1) }))
    .min(1)
    .max(5),
});
export type TicketAsk = z.infer<typeof TicketAskSchema>;
