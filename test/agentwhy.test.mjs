import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { analyze, renderHtml, renderJson, renderSarif } from "../dist/index.js";

const temporaryRoots = [];

afterEach(() => {
  while (temporaryRoots.length) rmSync(temporaryRoots.pop(), { recursive: true, force: true });
});

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), "agentwhy-test-"));
  temporaryRoots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(root, relative);
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, "utf8");
  }
  return root;
}

test("Codex resolves root-to-target and selects override before same-directory AGENTS.md", () => {
  const root = fixture({
    "AGENTS.md": "- Always write tests.\n",
    "src/AGENTS.md": "- Prefer standard instructions.\n",
    "src/AGENTS.override.md": "- Prefer the scoped override.\n",
    "src/service.ts": "export {};\n",
  });

  const result = analyze({ root, target: "src/service.ts", agents: ["codex"], generatedAt: "fixed" });
  const profile = result.profiles[0];
  assert.deepEqual(profile.effectiveSources.map((source) => source.path), ["AGENTS.md", "src/AGENTS.override.md"]);
  assert.equal(profile.sources.find((source) => source.path === "src/AGENTS.md").applied, false);
  assert.equal(result.findings.some((item) => item.ruleId === "AW006"), true);
  assert.equal(JSON.stringify(renderJson(result)).includes(root), false);
});

test("Codex skips an empty override and applies a non-empty AGENTS.md sibling", () => {
  const root = fixture({
    "src/AGENTS.override.md": "   \n",
    "src/AGENTS.md": "- Always run focused tests.\n",
    "src/service.ts": "export {};\n",
  });
  const result = analyze({ root, target: "src/service.ts", agents: ["codex"], generatedAt: "fixed" });
  const profile = result.profiles[0];
  assert.deepEqual(profile.effectiveSources.map((source) => source.path), ["src/AGENTS.md"]);
  assert.equal(profile.sources.find((source) => source.path.endsWith("override.md")).applied, false);
  assert.equal(result.findings.some((item) => item.ruleId === "AW007"), true);
});

test("opposite instruction polarity produces a deterministic conflict warning", () => {
  const root = fixture({
    "AGENTS.md": "- Always use npm for package management.\n",
    "src/AGENTS.md": "- Never use npm for package management.\n",
    "src/index.ts": "export {};\n",
  });
  const result = analyze({ root, target: "src/index.ts", agents: ["codex"], generatedAt: "fixed" });
  const conflict = result.findings.find((item) => item.ruleId === "AW001");
  assert.ok(conflict);
  assert.equal(conflict.severity, "warning");
  assert.deepEqual(conflict.locations.map((item) => item.path), ["AGENTS.md", "src/AGENTS.md"]);
});

test("broken local Markdown references are found without following external URLs", () => {
  const root = fixture({
    "AGENTS.md": "- Read [missing](docs/missing.md) and [public](https://example.com).\n",
    "src.ts": "export {};\n",
  });
  const result = analyze({ root, target: "src.ts", agents: ["codex"], generatedAt: "fixed" });
  const broken = result.findings.filter((item) => item.ruleId === "AW003");
  assert.equal(broken.length, 1);
  assert.match(broken[0].message, /docs\/missing\.md/);
});

test("configured instruction budget emits AW004", () => {
  const root = fixture({ "AGENTS.md": `- Always ${"document behavior ".repeat(20)}.\n` });
  const result = analyze({ root, target: ".", agents: ["codex"], budgetBytes: 20, generatedAt: "fixed" });
  assert.equal(result.findings.some((item) => item.ruleId === "AW004"), true);
});

test("secret-shaped values are detected and redacted from JSON and HTML", () => {
  const secret = `sk-${"A".repeat(30)}`;
  const root = fixture({ "AGENTS.md": `- Always use token=${secret} for tests.\n` });
  const result = analyze({ root, target: ".", agents: ["codex"], generatedAt: "fixed" });
  assert.equal(result.findings.some((item) => item.ruleId === "AW005"), true);
  assert.equal(renderJson(result).includes(secret), false);
  assert.equal(renderHtml(result).includes(secret), false);
});

test("standalone HTML escapes repository text and has no remote assets", () => {
  const root = fixture({
    "AGENTS.md": "- Always use <script>alert(1)</script> during demos.\n",
  });
  const result = analyze({ root, target: ".", agents: ["codex"], generatedAt: "fixed" });
  const html = renderHtml(result);
  assert.match(html, /^<!doctype html>/);
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.equal(/<(?:link|script|img)[^>]+(?:src|href)=["']https?:/i.test(html), false);
  assert.match(html, /application\/json/);
});

test("SARIF contains registered rules, relative paths, and stable fingerprints", () => {
  const root = fixture({ "AGENTS.md": "- Read [missing](missing.md).\n" });
  const result = analyze({ root, target: ".", agents: ["codex"], generatedAt: "fixed" });
  const sarif = JSON.parse(renderSarif(result));
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].tool.driver.rules.length, 7);
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, "AGENTS.md");
  assert.match(sarif.runs[0].results[0].partialFingerprints.agentwhyFingerprint, /^[a-f0-9]{16}$/);
});

test("cross-vendor profiles are explicitly marked best-effort", () => {
  const root = fixture({
    "CLAUDE.md": "- Prefer focused tests.\n",
    "GEMINI.md": "- Prefer focused tests.\n",
    ".github/copilot-instructions.md": "- Prefer focused tests.\n",
    ".cursorrules": "- Prefer focused tests.\n",
  });
  const result = analyze({ root, target: ".", agents: ["claude", "gemini", "copilot", "cursor"], generatedAt: "fixed" });
  assert.equal(result.profiles.every((profile) => profile.bestEffort), true);
  assert.equal(result.summary.sourcesApplied, 4);
});

test("target cannot escape the selected root", () => {
  const root = fixture({ "AGENTS.md": "- Always stay inside.\n" });
  assert.throws(() => analyze({ root, target: "../outside.ts", agents: ["codex"] }), /inside the selected root/);
});
