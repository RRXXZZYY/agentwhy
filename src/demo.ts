import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { analyze } from "./analyze.js";
import type { AnalysisResult } from "./types.js";

export function createDemoResult(): AnalysisResult {
  const root = mkdtempSync(path.join(tmpdir(), "agentwhy-demo-"));
  try {
    mkdirSync(path.join(root, "packages", "ui"), { recursive: true });
    mkdirSync(path.join(root, ".github"), { recursive: true });
    mkdirSync(path.join(root, ".cursor", "rules"), { recursive: true });

    writeFileSync(path.join(root, "AGENTS.md"), `# Workspace instructions

- Always use npm for package management.
- Keep public functions documented.
- Read the [release checklist](docs/release-checklist.md) before shipping.
`, "utf8");
    writeFileSync(path.join(root, "packages", "ui", "AGENTS.md"), `# Standard UI instructions

- Prefer CSS modules for component styles.
`, "utf8");
    writeFileSync(path.join(root, "packages", "ui", "AGENTS.override.md"), `# UI override

- Never use npm for package management.
- Keep public functions documented.
- Prefer accessible native elements.
`, "utf8");
    writeFileSync(path.join(root, ".github", "copilot-instructions.md"), `# Copilot

- Prefer small pull requests with focused tests.
`, "utf8");
    writeFileSync(path.join(root, ".cursor", "rules", "typescript.mdc"), `---
globs: ["packages/**/*.ts"]
---

- Use strict TypeScript settings.
`, "utf8");
    writeFileSync(path.join(root, "packages", "ui", "button.ts"), "export const button = true;\n", "utf8");

    return analyze({
      root,
      target: "packages/ui/button.ts",
      agents: ["codex", "copilot", "cursor"],
      generatedAt: "2026-08-31T00:00:00.000Z",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
