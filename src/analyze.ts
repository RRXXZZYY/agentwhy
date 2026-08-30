import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { isInside, normalizeRelative, resolveTarget } from "./path-utils.js";
import { resolveProfile } from "./profiles.js";
import type {
  AnalysisResult,
  AnalyzeOptions,
  Finding,
  FindingLocation,
  Instruction,
  ProfileResult,
  Severity,
  SourceFile,
} from "./types.js";

export const VERSION = "0.1.0";
export const DEFAULT_BUDGET_BYTES = 32 * 1024;

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "into", "is", "it", "of",
  "on", "or", "that", "the", "this", "to", "with", "you", "your", "please", "should", "must", "always",
  "never", "not", "do", "dont", "avoid", "prefer", "use", "using", "required", "require",
]);

const POSITIVE_PREFIX = /^(?:[-*+]\s*)?(?:always\s+|must\s+|required:\s*|require\s+|prefer\s+|use\s+)/i;
const NEGATIVE_PREFIX = /^(?:[-*+]\s*)?(?:never\s+|must\s+not\s+|do\s+not\s+|don't\s+|dont\s+|avoid\s+|disable\s+)/i;
const INSTRUCTION_PREFIX = /^(?:[-*+]\s+|\d+[.)]\s+|always\s+|never\s+|must\s+|do\s+not\s+|don't\s+|avoid\s+|prefer\s+|use\s+|keep\s+|ensure\s+)/i;

function normalizeInstruction(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_>#]/g, "")
    .replace(/^(?:[-+]\s*|\d+[.)]\s*)/, "")
    .replace(/\s+/g, " ")
    .replace(/[.!;:,]+$/g, "")
    .trim();
}

function contentTokens(text: string): string[] {
  return [...new Set(
    normalizeInstruction(text)
      .replace(/\b(?:must\s+not|do\s+not|don't|dont)\b/g, " ")
      .split(/[^\p{L}\p{N}_.-]+/u)
      .filter((token) => token.length > 1 && !STOPWORDS.has(token)),
  )].sort();
}

function parseInstructions(source: SourceFile): Instruction[] {
  const result: Instruction[] = [];
  let fenced = false;
  for (const [index, raw] of source.content.split(/\r?\n/).entries()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("```")) {
      fenced = !fenced;
      continue;
    }
    if (fenced || !INSTRUCTION_PREFIX.test(trimmed)) continue;
    const polarity = NEGATIVE_PREFIX.test(trimmed)
      ? "negative"
      : POSITIVE_PREFIX.test(trimmed)
        ? "positive"
        : "neutral";
    const normalized = normalizeInstruction(trimmed);
    if (!normalized) continue;
    result.push({
      source: source.path,
      line: index + 1,
      text: trimmed,
      normalized,
      polarity,
      tokens: contentTokens(trimmed),
    });
  }
  return result;
}

function fingerprint(ruleId: string, message: string, locations: FindingLocation[]): string {
  const stable = `${ruleId}\n${message}\n${locations.map((location) => `${location.path}:${location.line ?? 0}`).join("\n")}`;
  return createHash("sha256").update(stable).digest("hex").slice(0, 16);
}

function finding(
  ruleId: string,
  severity: Severity,
  title: string,
  message: string,
  locations: FindingLocation[],
): Finding {
  return { ruleId, severity, title, message, locations, fingerprint: fingerprint(ruleId, message, locations) };
}

function similarity(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const shared = left.filter((token) => rightSet.has(token)).length;
  return shared / Math.min(left.length, right.length);
}

function conflictFindings(instructions: Instruction[]): Finding[] {
  const findings: Finding[] = [];
  for (let leftIndex = 0; leftIndex < instructions.length; leftIndex += 1) {
    const left = instructions[leftIndex];
    if (!left || left.polarity === "neutral") continue;
    for (let rightIndex = leftIndex + 1; rightIndex < instructions.length; rightIndex += 1) {
      const right = instructions[rightIndex];
      if (!right || right.polarity === "neutral" || left.polarity === right.polarity) continue;
      if (left.source === right.source) continue;
      const score = similarity(left.tokens, right.tokens);
      if (score < 0.6 || Math.min(left.tokens.length, right.tokens.length) < 2) continue;
      const locations = [
        { path: left.source, line: left.line },
        { path: right.source, line: right.line },
      ];
      findings.push(finding(
        "AW001",
        "warning",
        "Likely conflicting instructions",
        `Opposite instructions share ${Math.round(score * 100)}% of their key terms. This is a heuristic; inspect both source lines.`,
        locations,
      ));
    }
  }
  return findings;
}

function duplicateFindings(instructions: Instruction[]): Finding[] {
  const byText = new Map<string, Instruction[]>();
  for (const instruction of instructions) {
    const entries = byText.get(instruction.normalized) ?? [];
    entries.push(instruction);
    byText.set(instruction.normalized, entries);
  }
  const findings: Finding[] = [];
  for (const entries of byText.values()) {
    const uniqueSources = new Set(entries.map((entry) => entry.source));
    if (entries.length < 2 || uniqueSources.size < 2) continue;
    findings.push(finding(
      "AW002",
      "note",
      "Duplicated instruction",
      `The same instruction appears in ${uniqueSources.size} applied sources and consumes context more than once.`,
      entries.map((entry) => ({ path: entry.source, line: entry.line })),
    ));
  }
  return findings;
}

const MARKDOWN_LINK = /\[[^\]]*]\(([^)]+)\)/g;

function brokenReferenceFindings(root: string, sources: SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const source of sources) {
    for (const [index, line] of source.content.split(/\r?\n/).entries()) {
      MARKDOWN_LINK.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = MARKDOWN_LINK.exec(line)) !== null) {
        const raw = match[1]?.trim().split(/\s+/)[0]?.replace(/^<|>$/g, "") ?? "";
        if (!raw || raw.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
        let withoutFragment: string;
        try {
          withoutFragment = decodeURIComponent(raw.split("#")[0] ?? "");
        } catch {
          findings.push(finding(
            "AW003",
            "warning",
            "Malformed local reference",
            "A local Markdown reference contains invalid percent encoding.",
            [{ path: source.path, line: index + 1 }],
          ));
          continue;
        }
        const candidate = path.resolve(path.dirname(source.absolutePath), withoutFragment);
        if (!isInside(root, candidate)) {
          findings.push(finding(
            "AW003",
            "warning",
            "Reference escapes repository root",
            "A local Markdown reference resolves outside the selected root and was not followed.",
            [{ path: source.path, line: index + 1 }],
          ));
        } else if (!existsSync(candidate)) {
          findings.push(finding(
            "AW003",
            "warning",
            "Broken local reference",
            `Referenced path does not exist: ${normalizeRelative(root, candidate)}`,
            [{ path: source.path, line: index + 1 }],
          ));
        }
      }
    }
  }
  return findings;
}

const SECRET_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "GitHub token", pattern: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { label: "OpenAI-style API key", pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { label: "AWS access key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "private key block", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: "credential assignment", pattern: /\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*['\"]?[A-Za-z0-9_./+=-]{16,}/i },
];

function secretFindings(sources: SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const source of sources) {
    for (const [index, line] of source.content.split(/\r?\n/).entries()) {
      for (const entry of SECRET_PATTERNS) {
        if (!entry.pattern.test(line)) continue;
        findings.push(finding(
          "AW005",
          "error",
          "Secret-shaped value in agent instructions",
          `${entry.label} pattern detected. The value is intentionally redacted from this report.`,
          [{ path: source.path, line: index + 1 }],
        ));
      }
    }
  }
  return findings;
}

function sourceFindings(profiles: ProfileResult[], budgetBytes: number): Finding[] {
  const findings: Finding[] = [];
  for (const profile of profiles) {
    const total = profile.effectiveSources.reduce((sum, source) => sum + source.bytes, 0);
    if (total > budgetBytes) {
      findings.push(finding(
        "AW004",
        "warning",
        "Instruction chain exceeds configured budget",
        `${profile.agent} applies ${total.toLocaleString("en-US")} bytes; configured budget is ${budgetBytes.toLocaleString("en-US")} bytes. Loading or truncation behavior can vary by agent.`,
        profile.effectiveSources.map((source) => ({ path: source.path })),
      ));
    }
    for (const source of profile.sources) {
      if (!source.applied && source.reason.startsWith("Shadowed")) {
        findings.push(finding(
          "AW006",
          "note",
          "Instruction file is shadowed",
          source.reason,
          [{ path: source.path }],
        ));
      }
      if (source.content.trim().length === 0) {
        findings.push(finding(
          "AW007",
          "warning",
          "Instruction candidate is empty",
          "The file is skipped during resolution and contributes no instructions.",
          [{ path: source.path }],
        ));
      }
      try {
        if (statSync(source.absolutePath).size !== source.bytes) {
          // A concurrent write can change size between reads. We intentionally
          // report only stable metadata and never retry with partial contents.
        }
      } catch {
        // The already-read snapshot remains useful if a file disappears.
      }
    }
  }
  return findings;
}

function findingOrder(left: Finding, right: Finding): number {
  const rank: Record<Severity, number> = { error: 0, warning: 1, note: 2 };
  return rank[left.severity] - rank[right.severity]
    || left.ruleId.localeCompare(right.ruleId)
    || left.fingerprint.localeCompare(right.fingerprint);
}

export function analyze(options: AnalyzeOptions): AnalysisResult {
  const { root, target, targetDirectory } = resolveTarget(options.root, options.target);
  const profiles = options.agents.map((agent) => resolveProfile(agent, root, target, targetDirectory));
  const appliedSources = profiles.flatMap((profile) => profile.effectiveSources);
  const uniqueApplied = [...new Map(appliedSources.map((source) => [`${source.agent}:${source.path}`, source])).values()];
  const instructions = uniqueApplied.flatMap(parseInstructions);
  const findings = [
    ...secretFindings(uniqueApplied),
    ...conflictFindings(instructions),
    ...duplicateFindings(instructions),
    ...brokenReferenceFindings(root, uniqueApplied),
    ...sourceFindings(profiles, options.budgetBytes ?? DEFAULT_BUDGET_BYTES),
  ].sort(findingOrder);

  return {
    schemaVersion: "1.0",
    tool: { name: "agentwhy", version: VERSION },
    root: ".",
    target: normalizeRelative(root, target),
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    profiles,
    instructions,
    findings,
    summary: {
      agents: profiles.length,
      sourcesFound: profiles.reduce((sum, profile) => sum + profile.sources.length, 0),
      sourcesApplied: appliedSources.length,
      estimatedTokens: appliedSources.reduce((sum, source) => sum + source.estimatedTokens, 0),
      errors: findings.filter((item) => item.severity === "error").length,
      warnings: findings.filter((item) => item.severity === "warning").length,
      notes: findings.filter((item) => item.severity === "note").length,
    },
  };
}
