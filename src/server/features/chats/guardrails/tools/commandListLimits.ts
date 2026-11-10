// The run that learns a project's / commands: a small model and no tools, in case it gets further
// than its first line, and stopped after 20 seconds.
export const LEARN_LIMITS = ['--model', 'haiku', '--tools', ''];
export const GIVE_UP_MS = 20_000;
