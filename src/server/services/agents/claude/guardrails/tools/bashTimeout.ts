// A tool's command may run long in a chat turn (its checks, say). Claude's own cap is 10 min.
export const BASH_MAX_MS = String(30 * 60_000);
