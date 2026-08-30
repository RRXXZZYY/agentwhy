# Positioning

AgentWhy is a provenance debugger, not a prompt manager.

| Product shape | Primary question | AgentWhy's boundary |
|---|---|---|
| Prompt template library | “What should I tell the model?” | No templates or generated policy |
| General Markdown linter | “Is this document well formed?” | Focused on target-specific resolution |
| Security scanner | “Is this repository vulnerable?” | Only instruction-layer hazards |
| Agent runtime tracer | “What happened during execution?” | Static inputs before a run |
| AgentWhy | “Which instructions apply here, and why?” | Deterministic provenance and surprises |

The visual report is the distribution hook: a maintainer can attach one file to
a pull request and show the effective stack without granting access to their
repository or an agent session. SARIF and strict exit codes make the same model
usable in CI.

The project will not claim perfect cross-vendor compatibility. Each non-Codex
profile stays visibly best-effort until an official, versioned behavior can be
tested against stable fixtures.
