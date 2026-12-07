# Develop Elaia

```bash
./run check        # format, lint, typecheck
./run test         # unit and webview tests
./run test:vscode  # a throwaway VS Code with Elaia loaded
./run test:e2e     # the whole flow, no VS Code: real tool, real agent, costs tokens
./run package      # dist/elaia.vsix
```

`./run test:e2e` needs the plugin on your `PATH`. It stops at `Create the PR` and never opens a PR.
`ELAIA_E2E_DIR=<folder>` keeps its files there, and a second run goes on from them.
