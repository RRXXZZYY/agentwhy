# Rule reference

AgentWhy findings are designed to be deterministic, explainable, and useful in
CI. None of the rules call a model or send file contents to a service.

## AW001 — likely instruction conflict

AgentWhy extracts instruction-shaped lines outside fenced code blocks, assigns
positive or negative polarity from explicit words such as `always`, `never`,
`must`, and `avoid`, then compares key terms across different applied sources.
A warning requires opposite polarity, at least two key terms, and at least 60%
overlap relative to the shorter instruction.

This catches direct contradictions such as “Always use npm for package
management” and “Never use npm for package management.” It deliberately does
not claim semantic proof. Rephrased, conditional, or domain-specific conflicts
can be missed.

## AW002 — duplicate instruction

The same normalized instruction occurs in two or more applied files. Markdown
markers, casing, trailing punctuation, and repeated whitespace are ignored.
The rule does not merge or rewrite files; it identifies avoidable context use.

## AW003 — unsafe or broken local reference

A Markdown link uses a relative path that does not exist, or resolves outside
the selected repository root. HTTP, HTTPS, mail, and anchor-only links are not
followed. Root-escaping references are never read.

## AW004 — budget risk

All effective instruction sources for one agent exceed `--budget-bytes`. The
default is 32 KiB because that is the documented default combined instruction
limit for Codex. Other agents can have different limits and loading behavior.
The finding is therefore a risk signal, not a truncation claim.

## AW005 — secret-shaped value

An applied instruction line resembles a GitHub token, OpenAI-style key, AWS
access key, private-key header, or long credential assignment. Reports show the
kind and location but never the detected value. Pattern matching can produce
false positives; rotate a real credential even if it was committed briefly.

## AW006 — shadowed instruction file

For the Codex profile, `AGENTS.override.md` wins over `AGENTS.md` in the same
directory. The ignored file is displayed in the stack so that an edit to it is
not mistaken for an effective policy change.

## AW007 — empty instruction candidate

An instruction candidate contains only whitespace and is skipped during
resolution. This often signals an unfinished repository policy or an override
that did not actually replace its sibling.
