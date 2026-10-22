import { createTurns } from '@/chat';
import type { AppDeps, AppState } from './types';

// Everything Elaia keeps in memory while it runs.
export function newState(deps: AppDeps): AppState {
  return {
    deps,
    projects: new Map(),
    turns: createTurns(),
    refreshing: new Map(),
    again: new Set(),
    advancing: new Set(),
    explainedStops: new Set(),
    setupAnswered: new Set(),
    setupGo: new Set(),
    setupAnswers: new Map(),
    setupAgent: new Map(),
    starting: new Set(),
    autoStarted: new Set(),
    keeping: new Map(),
    handingOver: new Map(),
    attention: new Map(),
    live: new Map(),
    slashCommands: new Map(),
    modelNames: new Map(),
    liveTokens: new Map(),
    queued: new Map(),
    startingTurns: new Set(),
    stopPressed: new Set(),
    heldForTrust: new Map(),
    heldSteps: new Map(),
    pendingHandOffs: new Map(),
    trustChats: new Map(),
    trustDeclined: new Set(),
    disposed: false,
    heard: new WeakSet(),
    typedLines: new Map(),
    liveTimer: null,
    viewing: null,
    known: new Map(),
    opened: new Set(),
    limitsAsk: { running: false, failed: false, lastAt: null },
  };
}
