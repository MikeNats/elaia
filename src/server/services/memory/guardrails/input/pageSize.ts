const PAGE = 12_000;

// Pages of one item, so a long chat never floods the agent's context.
export function page(items: string[], from: number, more: (next: number) => string): string {
  const out: string[] = [];
  let size = 0;
  let i = from;
  for (; i < items.length && (out.length === 0 || size + items[i]!.length <= PAGE); i++) {
    out.push(items[i]!);
    size += items[i]!.length;
  }
  if (i < items.length) out.push('', `… ${items.length - i} more. Next page: ${more(i)}`);
  return out.join('\n');
}
