// A card's name says which card it is: the same name is the same card. The plan card's name
// starts with PLAN.
const PLAN = 'plan:';

export const planName = (at: number) => `${PLAN}${at}`;
export const isPlanCard = (name: string) => name.startsWith(PLAN);
