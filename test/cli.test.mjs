import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const cli = path.resolve("dist/cli.js");

test("CLI reports its version", () => {
  const run = spawnSync(process.execPath, [cli, "--version"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout.trim(), "0.1.0");
});

test("demo writes a standalone visual report", () => {
  const root = mkdtempSync(path.join(tmpdir(), "agentwhy-cli-"));
  try {
    const out = path.join(root, "demo.html");
    const run = spawnSync(process.execPath, [cli, "demo", "--out", out], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(existsSync(out), true);
    const html = readFileSync(out, "utf8");
    assert.match(html, /Why did my agent/);
    assert.match(html, /AW001/);
    assert.match(html, /AGENTS\.override\.md/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("strict mode exits 1 for warnings", () => {
  const root = mkdtempSync(path.join(tmpdir(), "agentwhy-strict-"));
  try {
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "AGENTS.md"), "- Always use npm for package management.\n", "utf8");
    writeFileSync(path.join(root, "src", "AGENTS.md"), "- Never use npm for package management.\n", "utf8");
    writeFileSync(path.join(root, "src", "index.ts"), "export {};\n", "utf8");
    const run = spawnSync(process.execPath, [cli, "explain", "src/index.ts", "--root", root, "--strict"], { encoding: "utf8" });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stdout, /AW001/);
    assert.equal(run.stdout.includes(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
