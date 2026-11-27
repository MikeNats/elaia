import { MAX } from './checks/mapChecks';

export interface BriefInput {
  plan: string;
  fingerprint: string;
  commit: string;
  saveAs: string;
}

// One task of a map, to show the shape. madeFrom is filled in for the plan at hand.
const EXAMPLE = {
  version: 1,
  kind: 'ticket',
  id: 'short-ticket-id',
  title: 'What the ticket does, in user words',
  madeAt: '<now, ISO 8601>',
  maker: { model: '<your model id>' },
  areas: [
    {
      id: 'tokens',
      name: 'Tokens',
      path: 'src/features/auth/token',
      change: 'new',
      what: 'keys that agents use',
    },
  ],
  nodes: [
    {
      id: 'checkToken',
      file: 'src/features/auth/token/checkToken.ts',
      area: 'tokens',
      change: 'new',
      role: 'token to person',
    },
    { id: 'agent', file: 'AI agent', area: null, change: 'outside', role: 'calls the door' },
  ],
  links: [{ from: 'agent', to: 'checkToken', words: 'sends token' }],
  tasks: [
    {
      n: 2,
      title: 'An agent connects with its token',
      why: 'the token is its only key',
      parts: [
        {
          name: 'checkToken',
          what: 'turns the token into a person and one map',
          node: 'checkToken',
        },
      ],
    },
  ],
  help: {
    checkToken: {
      planned: [{ sign: '+', name: 'checkToken(request)', words: 'token to person and one map' }],
      what: 'One function: `checkToken(request)`. It turns the token an agent sends into a person and one map.',
      calledBy: 'The MCP door, step 2: `const ctx = await checkToken(request)`',
      steps: [
        {
          do: 'Read the header `Authorization: Bearer <token>`.',
          why: 'No header gives 404.',
          next: 'we have the raw token.',
        },
        {
          do: '`hashToken(token)` makes its SHA-256 hash.',
          why: 'The database keeps only hashes.',
          next: 'we have something to look up.',
        },
      ],
      whyThisWay: 'We look up by hash, so we never compare secrets by hand.',
      check: ['No header, a wrong token and a deleted token all give the same 404.'],
    },
  },
  unclear: [],
};

const RULES = `WHO READS THE MAP
A developer who may have little experience, and may not be a native English speaker.
Short, plain sentences, one idea each. Explain a hard word inside the sentence, the first time.
Put real names in backticks: files, functions, routes, tables. No idioms.

AREAS
- An area is a folder of the app, like \`src/features/tenancy\`. "path" is that folder.
- change: "new" (the plan makes the folder), "changed" (it changes files in it), "used" (its
  code is called, nothing in it changes). "what": a few words on what the area does.
- At most ${MAX.areas} areas. Join small folders that do one job.

NODES
- One node for each file on the plan's "- Create:" and "- Modify:" lines.
  change is "new" for Create and "changed" for Modify.
- If one plan line names several files, each file is its own node.
- "file" is spelled exactly as on the plan line, without line numbers like ":12-30".
- Every new or changed node must be a part of some task.
- Test files are files under test/, tests/ or __tests__/, or named *.test.* or *.spec.*.
  Leave them out. Add them as nodes only for a task that changes only tests; put them in one
  area named "Tests".
- Add "used" nodes for files the new code calls without changing them, only when the reader
  needs them to follow the flow. At most 6.
- Add "outside" nodes (area null) for callers outside the app, like "AI agent" or "Browser".
- id: short camelCase, unique. role: 2 to 5 words. At most ${MAX.nodes} nodes.

LINKS
- "from" calls, reads or shows "to". words: 1 to 3 words, like "checks token".
- Only the links that help a reader follow the flow.

TASKS
- One task for each "## Task N:" heading of the plan, with the same "n".
- Put them in REVIEW order: top-down. What a person sees or calls first comes first; helpers and
  storage come last. This is often the reverse of the plan's own order.
- A later task must never call into an earlier one: the check refuses that.
- title: what it solves, in user words. why: one short line.
- parts: the pieces of the task, top-down. Each part points at one node.
- A task that changes no file (a final check, a CI run) has an empty "parts" list.

HELP: one entry for each new or changed node, under the node's id
- planned: the names the plan adds (+), changes (~) or removes (-), each with a few words.
  These are names, not code.
- what: one or two lines, with the real route or function name.
- calledBy: who uses it, with the real call.
- steps: 1 to ${MAX.steps} steps, in the order things happen. "do": the action, with real names.
  "why": one short reason. "next": what this step gets ready for the next one.
- whyThisWay: one or two lines: the choice the plan made, and the option it did not take.
- check: 1 to ${MAX.checks} points a reviewer must check in the real code.

UNCLEAR
- If the plan does not say enough to explain something, do not guess. Add
  { "where": "<node id or task n>", "question": "<what is missing>" }.
  The person sees these questions before they sign off.

LIMITS
- A task title or why, a part name or what, a node role: at most ${MAX.line} characters each.
- The size numbers in this brief are aims: going over gives a warning, not a refusal.

SAVING
- Write your draft file outside the repo, for example in /tmp, so nobody commits it.
- For a plan that is already built, the person running the trial passes the commit where the
  plan started: \`elaia map make <plan> --commit <ref>\`.
`;

// What a fresh agent needs to make the map of one version of a plan, and save it.
export function brief(input: BriefInput): string {
  const madeFrom = { plan: input.plan, fingerprint: input.fingerprint, commit: input.commit };
  const { version, kind, id, title, ...rest } = EXAMPLE;
  const shape = JSON.stringify({ version, kind, id, title, madeFrom, ...rest }, null, 2);
  return [
    'You make a plan map: a picture of a plan that a person reviews before any code exists.',
    'You did not write this plan. Read it as a careful reviewer would. Read the code it touches,',
    'read-only, so the names and calls you write are real.',
    '',
    `Plan: ${input.plan}`,
    '',
    'Write one JSON file, then run:',
    `  elaia map save ${input.saveAs} <your file>`,
    'It runs checks. If it prints problems, fix your file and save again, until it says "Saved".',
    '',
    'THE SHAPE (one task shown; keep madeFrom exactly as it is here)',
    shape,
    '',
    RULES,
  ].join('\n');
}
