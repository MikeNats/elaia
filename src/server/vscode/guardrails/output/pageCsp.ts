// Only our own bundle may run: a nonce for the script, no inline anything. Text an agent wrote
// shows on this page, and none of it can run.
export const pageCsp = (cspSource: string, nonce: string): string =>
  [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource}`,
    `font-src ${cspSource}`,
    `script-src 'nonce-${nonce}'`,
  ].join('; ');
