// A card's name says which card it is: the same name is the same card. A Build card's name
// starts with one of the first two: the plan card, or Continue. The tool's question: ASK.
const PLAN = 'plan:';
// Old saved chats hold Build again and Continue cards under this name: still known, so they go.
const AGAIN = 'build-again:';
const ASK = 'ask:';
const KEEP = 'keep:';

export const planName = (at: number) => `${PLAN}${at}`;
export const askName = (id: string) => `${ASK}${id}`;
// The rules card: its list and your answers so far, so each answer is a new card.
export const keepName = (list: string, said: string) => `${KEEP}${list}:${said}`;
export const isPlanCard = (name: string) => name.startsWith(PLAN);
export const isAskCard = (name: string) => name.startsWith(ASK);
// A card with this ticket's Build button on it.
export const isBuildCard = (name: string) => isPlanCard(name) || name.startsWith(AGAIN);
