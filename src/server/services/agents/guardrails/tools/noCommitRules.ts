// No commit as deny rules: every usual spelling of git commit. ACP checks them itself; Claude
// gets a flag file and a hook instead, as changed rules would restart it.
export const NO_COMMIT = [
  'Bash(git commit:*)',
  'Bash(git commit)',
  'Bash(git -C * commit*)',
  'Bash(*&& git commit*)',
  'Bash(*; git commit*)',
];
