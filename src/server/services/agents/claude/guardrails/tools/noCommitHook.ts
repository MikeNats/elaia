// git commit in the Bash call on stdin (JSON): at the start, or after && || ; | & or a new line,
// past VAR=value, with or without -C <dir>. A quoted "; git commit" also counts: safe side.
const GIT_COMMIT = String.raw`("command": *"|&&|\|\||;|\||&|\\n) *([A-Za-z_][A-Za-z0-9_]*=[^ ]* +)*git +(-C +(\\"[^"]*\\"|[^ ;&|"]+) +)?commit( |"|\\|;|&|\||$)`;

// Blocks git commit while the chat's No commit flag file exists. A hook and a file, not deny
// rules: changed rules would restart the chat's claude.
export const NO_COMMIT_HOOK =
  'f="$ELAIA_LIVE_FILE"; [ -n "$f" ] && [ -e "${f%.txt}.no-commit" ] || exit 0; ' +
  `grep -Eq '${GIT_COMMIT}' && { echo "No commit is on in this chat, so it cannot commit. ` +
  'I commit myself, or press Commit all now." >&2; exit 2; }; exit 0';
