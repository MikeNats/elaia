// How to start one open claude. `fixed` = what must match to reuse it (built by the caller).
export interface SpawnSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  fixed: string;
  // The saved session the turn needs its claude to be in. Left out: not checked.
  session?: string | null;
}

// How one turn on it ended.
export interface TurnEnd {
  code: number | null;
  stderr: string;
  sawResult: boolean;
  stopped: boolean;
  // Set when the command could not start at all.
  missing: boolean;
}
