import { splitCommands, unwrap } from './splitCommand';

// Programs that run other code: their rule allows only the exact command.
const RUNS_CODE = new Set(
  'sh bash zsh env xargs node python python3 npx sudo eval exec bunx deno ruby perl'.split(' '),
);
const RUNS_CODE_SUBCOMMANDS = new Set(['npm exec', 'pnpm dlx', 'yarn dlx']);
// A program by its plain name, and a subcommand word after it.
const PLAIN_PROGRAM = /^[A-Za-z0-9][\w.+-]*$/;
const PLAIN_WORD = /^[A-Za-z][\w:-]*$/;
const ASSIGNMENT = /^[A-Za-z_]\w*=/;

const commandOf = (input: unknown): string => {
  const command =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>).command : null;
  return typeof command === 'string' ? command.trim() : '';
};

// The rules that let this call through, one per command of the chain, built from the full
// command. Claude checks each command on its own, and a `cd` outside the project asks too.
// Empty when Claude would read a rule as more than one (see asClaudeReads): none is safe to give.
export function allowRule(name: string, input: unknown): string {
  if (name !== 'Bash') return name;
  const command = commandOf(input);
  const rules = [...new Set(splitCommands(command).flatMap(ruleFor))];
  // Nothing left (an empty command): the exact command, never `Bash`, which allows every command.
  const all = rules.length > 0 ? rules : [`Bash(${command})`];
  return all.every(oneClaudeRule) ? all.join(',') : '';
}

// How Claude itself splits --allowedTools: at a comma or a space outside (...). It keeps no
// count, so the first `)` ends the rule: `Bash(ls $(pwd) Bash .)` holds a bare `Bash`.
export function asClaudeReads(joined: string): string[] {
  const rules: string[] = [];
  let current = '';
  let inside = false;
  const cut = () => {
    if (current.trim() !== '') rules.push(current.trim());
    current = '';
  };
  for (const c of joined) {
    if ((c === ',' || c === ' ') && !inside) {
      cut();
      continue;
    }
    if (c === '(') inside = true;
    else if (c === ')') inside = false;
    current += c;
  }
  cut();
  return rules;
}

// A rule Claude reads as this one rule, and nothing more.
const oneClaudeRule = (rule: string): boolean => {
  const read = asClaudeReads(rule);
  return read.length === 1 && read[0] === rule.trim();
};

// Saved rules you may allow: Claude reads each one as shown, so none hides a bare `Bash`.
export const safeToAllow = (joined: string): boolean =>
  joined !== '' && splitRules(joined).every(oneClaudeRule);

// One command's rule: program and subcommand (`Bash(git commit:*)`, so `git push` stays out),
// or the exact command (`cd` too: `Bash(cd:*)` would allow a cd anywhere). Past an unknown
// VAR=value Claude matches no wider rule.
function ruleFor(part: string): string[] {
  const exact = [`Bash(${part})`];
  const words = part.split(/\s+/);
  if (ASSIGNMENT.test(words[0] ?? '')) return exact;
  const [program, word] = unwrap(words);
  if (program === undefined || program === 'cd' || RUNS_CODE.has(program)) return exact;
  if (RUNS_CODE_SUBCOMMANDS.has(`${program} ${word}`)) return exact;
  return PLAIN_PROGRAM.test(program) && word !== undefined && PLAIN_WORD.test(word)
    ? [`Bash(${program} ${word}:*)`]
    : exact;
}

// A whole rule (`Edit`, `Bash(...)`), and the start of the next one (`Edit`, `Bash(`).
const WHOLE_RULE = /^(\s*[A-Za-z_][\w-]*(\(.*\))?)?$/s;
const RULE_START = /^\s*[A-Za-z_][\w-]*(\(|$)/;

// Saved rules come joined by commas. A comma splits only where a whole rule ends and the next
// starts, so `Bash(sh -c "echo a, b")` stays one rule, and an open quote or a trailing `\` in
// `Bash(echo it's),Edit` cannot hide the `Edit` after it.
export function splitRules(joined: string): string[] {
  const rules: string[] = [];
  for (const piece of joined.split(',')) {
    const last = rules.length - 1;
    if (last >= 0 && !(WHOLE_RULE.test(rules[last] ?? '') && RULE_START.test(piece))) {
      rules[last] += `,${piece}`;
    } else rules.push(piece);
  }
  return rules.filter((rule) => rule !== '');
}
