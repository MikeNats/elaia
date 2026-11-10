// The model a chat runs on: yours if you picked one this agent has, else the tool's wish.
// A family wish ("opus") becomes the agent's first model of that family, its newest.
export function modelFor(
  picked: string | null,
  wish: string,
  models: { id: string }[],
): string | null {
  const has = (id: string) => models.some((m) => m.id === id);
  if (picked && has(picked)) return picked;
  if (!wish) return null;
  if (has(wish)) return wish;
  if (wish.includes('-')) return null;
  return models.find((m) => m.id.startsWith(`claude-${wish}-`))?.id ?? null;
}
