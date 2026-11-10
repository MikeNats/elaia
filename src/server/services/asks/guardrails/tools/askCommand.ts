import type { Store } from '@/server/store/saved';

// `elaia settings`: what this project's settings are now, as the tool last listed them.
export function settingsList(store: Store, project: string | null): string {
  if (!project) return 'This folder is not an Elaia project. Add --project PATH.';
  const list = store.settings.get(project);
  if (list.length === 0) return 'No settings are known for this project yet.';
  const lines = list.map((s) => {
    const can = s.options ? `  (can be: ${s.options.join(', ')})` : '';
    return `${s.key} = ${s.value}   ${s.label}${can}`;
  });
  const how = 'To change one: elaia setting <name> <value>. The person decides on a card.';
  return [...lines, '', how].join('\n');
}

// `elaia setting <name> <value>`: records an ask. Only the person's click changes anything.
export function askSetting(
  store: Store,
  project: string | null,
  words: string[],
  thread: string,
): string {
  if (!project) return 'This folder is not an Elaia project. Add --project PATH.';
  const [key = '', ...rest] = words;
  const value = rest.join(' ').trim();
  if (!key || !value) {
    return 'Say which and to what: elaia setting <name> <value>. See them: elaia settings';
  }
  const setting = store.settings.get(project).find((s) => s.key === key);
  if (!setting) return `There is no setting "${key}". See them: elaia settings`;
  if (setting.options && !setting.options.includes(value)) {
    return `"${key}" can be: ${setting.options.join(', ')}`;
  }
  if (setting.value === value) return `"${key}" is already ${value}. Nothing to ask.`;
  store.asks.set(
    { project, thread },
    { kind: 'setting', key, value, at: new Date().toISOString() },
  );
  const change = `${setting.label}: ${setting.value} → ${value}`;
  return `Asked. Elaia shows the person a card: ${change}. Nothing changes until they press Change.`;
}

const RULE_MAX = 500;

// `elaia rule <text>`: asks to add one rule every agent in this project follows. Only the
// person's click adds it.
export function askRule(
  store: Store,
  project: string | null,
  words: string[],
  thread: string,
): string {
  if (!project) return 'This folder is not an Elaia project. Add --project PATH.';
  const text = words.join(' ').trim();
  if (!text) return 'Say the rule: elaia rule <text>';
  if (text.includes('\n')) return 'One rule is one line.';
  if (text.length > RULE_MAX) return `Keep a rule under ${RULE_MAX} characters.`;
  store.asks.set(
    { project, thread },
    { kind: 'rule', key: '', value: text, at: new Date().toISOString() },
  );
  return 'Asked. Elaia shows the person a card with the rule. Nothing changes until they press Add rule.';
}
