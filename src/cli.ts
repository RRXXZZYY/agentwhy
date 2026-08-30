#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { analyze, DEFAULT_BUDGET_BYTES, VERSION } from "./analyze.js";
import { createDemoResult } from "./demo.js";
import { renderHtml, renderJson, renderPretty, renderSarif } from "./reporters.js";
import { RULES } from "./rules.js";
import type { AgentName, AnalysisResult, OutputFormat } from "./types.js";

const ALL_AGENTS: AgentName[] = ["codex", "claude", "gemini", "copilot", "cursor"];

interface ParsedArgs {
  command: "explain" | "demo" | "rules" | "help" | "version";
  target: string;
  root: string;
  agents: AgentName[];
  format: OutputFormat;
  out?: string;
  strict: boolean;
  budgetBytes: number;
}

function help(): string {
  return `AgentWhy ${VERSION} — explain which AI coding-agent instructions apply and why.

Usage:
  agentwhy explain <target> [options]
  agentwhy demo [--out agentwhy-demo.html]
  agentwhy rules

Options:
  --root <directory>       Repository root (default: current directory)
  --agent <name|all>       codex, claude, gemini, copilot, cursor, or all
                           Repeat to select multiple profiles (default: codex)
  --format <type>          pretty, json, html, or sarif (default: pretty)
  --out <file>             Write the report to a file
  --budget-bytes <number>  Instruction budget warning threshold (default: ${DEFAULT_BUDGET_BYTES})
  --strict                 Exit 1 when errors or warnings are found
  -h, --help               Show help
  -v, --version            Show version

Examples:
  agentwhy explain src/service.ts
  agentwhy explain packages/api/index.ts --agent all --format html --out why.html
  agentwhy demo --out agentwhy-demo.html
`;
}

function requireValue(args: string[], index: number, flag: string): string {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
  return value;
}

function parseAgent(value: string): AgentName[] {
  if (value === "all") return ALL_AGENTS;
  if (ALL_AGENTS.includes(value as AgentName)) return [value as AgentName];
  throw new Error(`Unknown agent profile: ${value}`);
}

function parseArgs(argv: string[]): ParsedArgs {
  if (argv.includes("--help") || argv.includes("-h")) {
    return { command: "help", target: ".", root: ".", agents: ["codex"], format: "pretty", strict: false, budgetBytes: DEFAULT_BUDGET_BYTES };
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    return { command: "version", target: ".", root: ".", agents: ["codex"], format: "pretty", strict: false, budgetBytes: DEFAULT_BUDGET_BYTES };
  }

  const first = argv[0];
  const command = first === "demo" || first === "rules" || first === "explain" ? first : "explain";
  const start = first === command ? 1 : 0;
  let target = ".";
  let root = ".";
  let agents: AgentName[] = [];
  let format: OutputFormat = command === "demo" ? "html" : "pretty";
  let out: string | undefined;
  let strict = false;
  let budgetBytes = DEFAULT_BUDGET_BYTES;

  for (let index = start; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg) continue;
    if (arg === "--root") {
      root = requireValue(argv, index, arg); index += 1;
    } else if (arg === "--agent") {
      agents.push(...parseAgent(requireValue(argv, index, arg))); index += 1;
    } else if (arg === "--format") {
      const value = requireValue(argv, index, arg) as OutputFormat;
      if (!["pretty", "json", "html", "sarif"].includes(value)) throw new Error(`Unknown format: ${value}`);
      format = value; index += 1;
    } else if (arg === "--out") {
      out = requireValue(argv, index, arg); index += 1;
    } else if (arg === "--budget-bytes") {
      const value = Number(requireValue(argv, index, arg));
      if (!Number.isInteger(value) || value < 1) throw new Error("--budget-bytes must be a positive integer.");
      budgetBytes = value; index += 1;
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (target === ".") {
      target = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  const uniqueAgents = agents.length === 0 ? ["codex" as const] : [...new Set(agents)];
  return {
    command,
    target,
    root,
    agents: uniqueAgents,
    format,
    ...(out ? { out } : {}),
    strict,
    budgetBytes,
  };
}

function render(result: AnalysisResult, format: OutputFormat): string {
  switch (format) {
    case "pretty": return `${renderPretty(result)}\n`;
    case "json": return renderJson(result);
    case "html": return renderHtml(result);
    case "sarif": return renderSarif(result);
  }
}

function writeOutput(content: string, out: string | undefined): void {
  if (!out || out === "-") {
    process.stdout.write(content);
    return;
  }
  const destination = path.resolve(out);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, content, "utf8");
  process.stdout.write(`Wrote ${out}\n`);
}

function printRules(): void {
  const width = Math.max(...RULES.map((rule) => rule.name.length));
  for (const rule of RULES) {
    process.stdout.write(`${rule.id}  ${rule.defaultSeverity.padEnd(7)}  ${rule.name.padEnd(width)}  ${rule.description}\n`);
  }
}

export function main(argv = process.argv.slice(2)): number {
  try {
    const parsed = parseArgs(argv);
    if (parsed.command === "help") { process.stdout.write(help()); return 0; }
    if (parsed.command === "version") { process.stdout.write(`${VERSION}\n`); return 0; }
    if (parsed.command === "rules") { printRules(); return 0; }

    const result = parsed.command === "demo"
      ? createDemoResult()
      : analyze({
          root: parsed.root,
          target: parsed.target,
          agents: parsed.agents,
          budgetBytes: parsed.budgetBytes,
        });
    writeOutput(render(result, parsed.format), parsed.out);
    return parsed.strict && (result.summary.errors > 0 || result.summary.warnings > 0) ? 1 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`agentwhy: ${message}\nRun "agentwhy --help" for usage.\n`);
    return 2;
  }
}

process.exitCode = main();
