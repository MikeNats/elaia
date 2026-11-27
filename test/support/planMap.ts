import type { PlanMap } from '@/shared/planMap/shape';

// A small plan as a workflow tool writes one. Task 1 is the helper, built first; task 3 is what you see.
export const PLAN_TEXT = `# Pin count Implementation Plan

**Goal:** The toolbar shows how many pins are on the map.

## Task 1: Hidden pins do not count

**Files:**
- Create: \`src/features/map/store/countPins.ts\`
- Test: \`test/unit/map/countPins.test.ts\`

## Task 2: The count follows your edits

**Files:**
- Create: \`src/features/pins/usePinCount.ts\`
- Modify: \`src/features/map/store/pins.ts:10-20\`

## Task 3: The toolbar shows a pin count

**Files:**
- Modify: \`src/features/map/toolbar/Toolbar.tsx\`
- Create: \`src/features/pins/PinCount.tsx\` (shows the number)
`;

// The files the repo holds at the plan's commit: what the plan changes or uses.
export const REPO_FILES = [
  'src/features/map/toolbar/Toolbar.tsx',
  'src/features/map/store/pins.ts',
  'src/shared/ui/Badge.tsx',
];

const help = (name: string) => ({
  planned: [{ sign: '+' as const, name, words: 'does its one job' }],
  what: `\`${name}\` does one job.`,
  calledBy: 'The toolbar',
  steps: [{ do: `Run \`${name}\`.`, why: 'It is needed.', next: 'the next part can use it.' }],
  whyThisWay: 'It is the simplest way.',
  check: ['It does its one job.'],
});

// A map that passes every check against PLAN_TEXT and REPO_FILES, in review order (3, 2, 1).
// Tests break one thing at a time.
export function aMap(fingerprint = '0123456789ab', commit = 'a'.repeat(40)): PlanMap {
  return {
    version: 1,
    kind: 'ticket',
    id: 'pin-count',
    title: 'Show how many pins are on the map',
    madeFrom: { plan: 'docs/plan.md', fingerprint, commit },
    madeAt: '2026-11-26T10:00:00.000Z',
    maker: { model: 'test' },
    areas: [
      {
        id: 'toolbar',
        name: 'Toolbar',
        path: 'src/features/map/toolbar',
        change: 'changed',
        what: 'the bar of tools',
      },
      {
        id: 'pins',
        name: 'Pin count',
        path: 'src/features/pins',
        change: 'new',
        what: 'counts pins',
      },
      {
        id: 'store',
        name: 'Map store',
        path: 'src/features/map/store',
        change: 'changed',
        what: 'holds the map',
      },
      { id: 'ui', name: 'UI kit', path: 'src/shared/ui', change: 'used', what: 'shared parts' },
    ],
    nodes: [
      {
        id: 'toolbar',
        file: 'src/features/map/toolbar/Toolbar.tsx',
        area: 'toolbar',
        change: 'changed',
        role: 'the bar of tools',
      },
      {
        id: 'pinCount',
        file: 'src/features/pins/PinCount.tsx',
        area: 'pins',
        change: 'new',
        role: 'shows the number',
      },
      {
        id: 'usePinCount',
        file: 'src/features/pins/usePinCount.ts',
        area: 'pins',
        change: 'new',
        role: 'gives the live number',
      },
      {
        id: 'pins',
        file: 'src/features/map/store/pins.ts',
        area: 'store',
        change: 'changed',
        role: 'holds every pin',
      },
      {
        id: 'countPins',
        file: 'src/features/map/store/countPins.ts',
        area: 'store',
        change: 'new',
        role: 'counts the pins',
      },
      {
        id: 'badge',
        file: 'src/shared/ui/Badge.tsx',
        area: 'ui',
        change: 'used',
        role: 'a small number box',
      },
    ],
    links: [
      { from: 'toolbar', to: 'pinCount', words: 'shows' },
      { from: 'pinCount', to: 'badge', words: 'uses' },
      { from: 'pinCount', to: 'usePinCount', words: 'gets the number' },
      { from: 'usePinCount', to: 'pins', words: 'listens to' },
      { from: 'usePinCount', to: 'countPins', words: 'counts with' },
    ],
    tasks: [
      {
        n: 3,
        title: 'You see the pin count in the toolbar',
        why: 'what you see on screen',
        parts: [
          { name: 'Toolbar slot', what: 'one more place on the right', node: 'toolbar' },
          { name: 'PinCount', what: 'shows the number in a Badge', node: 'pinCount' },
        ],
      },
      {
        n: 2,
        title: 'The count follows your edits',
        why: 'the number changes at once',
        parts: [
          { name: 'usePinCount', what: 'gives the live number', node: 'usePinCount' },
          { name: 'Pins changed signal', what: 'the store tells listeners', node: 'pins' },
        ],
      },
      {
        n: 1,
        title: 'Hidden pins do not count',
        why: 'the number matches what you see',
        parts: [{ name: 'countPins', what: 'counts only the pins you see', node: 'countPins' }],
      },
    ],
    help: {
      toolbar: help('Toolbar'),
      pinCount: help('PinCount'),
      usePinCount: help('usePinCount'),
      pins: help('onPinsChanged'),
      countPins: help('countPins'),
    },
    unclear: [],
  };
}
