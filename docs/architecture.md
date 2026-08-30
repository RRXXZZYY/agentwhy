# Architecture

AgentWhy has four small stages:

```text
target path
    │
    ▼
profile resolver ──► ordered source stack
    │
    ▼
deterministic analyzers ──► findings + fingerprints
    │
    ▼
terminal / JSON / SARIF / standalone HTML
```

## Resolution

The target is resolved inside an explicit repository root. Agent profiles then
discover candidate files and record both selected and ignored sources. The
Codex resolver walks ancestor directories from root to the target directory and
chooses one non-empty-name candidate per directory, preferring
`AGENTS.override.md` to `AGENTS.md`.

Absolute paths exist only in the in-process snapshot used to resolve local
references. Public renderers emit normalized root-relative paths and omit raw
source contents.

## Analysis

Analyzers operate on the immutable source snapshot. Findings use stable
SHA-256-derived fingerprints based on rule, message, and relative locations.
The conflict detector is lexical by design: its evidence is inspectable, its
threshold is documented, and the same input always yields the same result.

## Rendering

JSON uses schema version `1.0`. SARIF targets version 2.1.0 and registers every
rule in the tool driver. HTML embeds escaped structured data and inline CSS; it
contains no executable report logic and no remote assets. The demo uses a
temporary synthetic repository and deletes it after analysis.

## Trust boundary

Instruction files are untrusted repository input. AgentWhy does not execute
them, fetch their links, render their Markdown, or interpolate their text into
HTML without escaping. Local links are checked only after containment under the
selected root is proven.
