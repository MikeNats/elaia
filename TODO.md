# TODO

## Other agents get one open process too, through ACP

Today only Claude gets live lines and (soon) one open process per chat. The other agents go through
the generic adapter: one process per message, no hooks. ACP (Agent Client Protocol) is the shared way
to drive them. Build it when a second tool is installed.

- Kimi: `kimi acp`, but ⚠️ `kimi-cli` is archived; there is a new "Kimi Code CLI".
- GPT: through Codex (`codex-acp`), which is not one of Elaia's tools today.
- Gemini: `gemini --acp`. Cursor: `agent acp`. Copilot: `copilot --acp`. opencode: `opencode acp`.

Research: `docs/superpowers/reports/Chat UIs driving coding agents.md` (git-ignored, on this Mac).
