import { existsSync, readFileSync, statSync, readdirSync } from "node:fs";
import path from "node:path";
import type { AgentName, ProfileResult, SourceFile } from "./types.js";
import { ancestorDirectories, normalizeRelative } from "./path-utils.js";

const TOKEN_DIVISOR = 4;

function readSource(
  root: string,
  absolutePath: string,
  agent: AgentName,
  applied: boolean,
  reason: string,
  order: number,
  bestEffort: boolean,
): SourceFile {
  const content = readFileSync(absolutePath, "utf8");
  return {
    agent,
    path: normalizeRelative(root, absolutePath),
    absolutePath,
    directory: normalizeRelative(root, path.dirname(absolutePath)),
    content,
    bytes: Buffer.byteLength(content),
    estimatedTokens: Math.ceil(content.length / TOKEN_DIVISOR),
    applied,
    reason,
    order,
    bestEffort,
  };
}

function existingFile(candidate: string): boolean {
  try {
    return existsSync(candidate) && statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function hasContent(candidate: string): boolean {
  try {
    return readFileSync(candidate, "utf8").trim().length > 0;
  } catch {
    return false;
  }
}

function resolveCodex(root: string, targetDirectory: string): ProfileResult {
  const sources: SourceFile[] = [];
  let order = 0;
  for (const directory of ancestorDirectories(root, targetDirectory)) {
    const override = path.join(directory, "AGENTS.override.md");
    const standard = path.join(directory, "AGENTS.md");
    const hasOverride = existingFile(override);
    const hasStandard = existingFile(standard);
    const usableOverride = hasOverride && hasContent(override);
    const usableStandard = hasStandard && hasContent(standard);
    if (usableOverride) {
      sources.push(readSource(root, override, "codex", true, "Selected first in this directory.", order++, false));
      if (hasStandard) {
        sources.push(readSource(
          root,
          standard,
          "codex",
          false,
          usableStandard ? "Shadowed by AGENTS.override.md in the same directory." : "Empty; skipped during resolution.",
          order++,
          false,
        ));
      }
    } else if (usableStandard) {
      if (hasOverride) {
        sources.push(readSource(root, override, "codex", false, "Empty; skipped during resolution.", order++, false));
      }
      sources.push(readSource(root, standard, "codex", true, "Selected for this directory.", order++, false));
    } else {
      if (hasOverride) sources.push(readSource(root, override, "codex", false, "Empty; skipped during resolution.", order++, false));
      if (hasStandard) sources.push(readSource(root, standard, "codex", false, "Empty; skipped during resolution.", order++, false));
    }
  }
  return {
    agent: "codex",
    bestEffort: false,
    sources,
    effectiveSources: sources.filter((source) => source.applied),
  };
}

function resolveAncestorNamed(
  root: string,
  targetDirectory: string,
  agent: "claude" | "gemini",
  filename: string,
): ProfileResult {
  const sources: SourceFile[] = [];
  for (const directory of ancestorDirectories(root, targetDirectory)) {
    const candidate = path.join(directory, filename);
    if (existingFile(candidate)) {
      sources.push(readSource(root, candidate, agent, true, `Discovered ${filename} on the target's ancestor chain.`, sources.length, true));
    }
  }
  return { agent, bestEffort: true, sources, effectiveSources: sources };
}

function resolveCopilot(root: string): ProfileResult {
  const candidate = path.join(root, ".github", "copilot-instructions.md");
  const sources = existingFile(candidate)
    ? [readSource(root, candidate, "copilot", true, "Repository-wide Copilot instruction file.", 0, true)]
    : [];
  return { agent: "copilot", bestEffort: true, sources, effectiveSources: sources };
}

function simpleGlobMatches(glob: string, target: string): boolean {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "::DOUBLE_STAR::")
    .replace(/\*/g, "[^/]*")
    .replace(/::DOUBLE_STAR::/g, ".*")
    .replace(/\?/g, "[^/]");
  try {
    return new RegExp(`^${escaped}$`).test(target);
  } catch {
    return false;
  }
}

function cursorGlobs(content: string): string[] {
  const frontmatter = /^---\s*\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? "";
  const line = /^globs:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim();
  if (!line) return [];
  const unwrapped = line.replace(/^\[/, "").replace(/\]$/, "");
  return unwrapped
    .split(",")
    .map((entry) => entry.trim().replace(/^['\"]|['\"]$/g, ""))
    .filter(Boolean);
}

function resolveCursor(root: string, target: string): ProfileResult {
  const sources: SourceFile[] = [];
  const legacy = path.join(root, ".cursorrules");
  if (existingFile(legacy)) {
    sources.push(readSource(root, legacy, "cursor", true, "Legacy repository-wide Cursor rules.", sources.length, true));
  }

  const rulesDirectory = path.join(root, ".cursor", "rules");
  if (existsSync(rulesDirectory)) {
    const targetRel = normalizeRelative(root, target);
    let entries: string[] = [];
    try {
      entries = readdirSync(rulesDirectory)
        .filter((entry) => entry.endsWith(".mdc"))
        .sort((a, b) => a.localeCompare(b));
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      const candidate = path.join(rulesDirectory, entry);
      const content = readFileSync(candidate, "utf8");
      const globs = cursorGlobs(content);
      const applied = globs.length === 0 || globs.some((glob) => simpleGlobMatches(glob, targetRel));
      sources.push(readSource(
        root,
        candidate,
        "cursor",
        applied,
        globs.length === 0
          ? "No simple globs field found; treated as repository-wide."
          : applied
            ? `Target matches: ${globs.join(", ")}`
            : `Target does not match: ${globs.join(", ")}`,
        sources.length,
        true,
      ));
    }
  }

  return {
    agent: "cursor",
    bestEffort: true,
    sources,
    effectiveSources: sources.filter((source) => source.applied),
  };
}

export function resolveProfile(
  agent: AgentName,
  root: string,
  target: string,
  targetDirectory: string,
): ProfileResult {
  switch (agent) {
    case "codex": return resolveCodex(root, targetDirectory);
    case "claude": return resolveAncestorNamed(root, targetDirectory, "claude", "CLAUDE.md");
    case "gemini": return resolveAncestorNamed(root, targetDirectory, "gemini", "GEMINI.md");
    case "copilot": return resolveCopilot(root);
    case "cursor": return resolveCursor(root, target);
  }
}
