export type AgentName = "codex" | "claude" | "gemini" | "copilot" | "cursor";
export type Severity = "error" | "warning" | "note";
export type OutputFormat = "pretty" | "json" | "html" | "sarif";

export interface SourceFile {
  agent: AgentName;
  path: string;
  absolutePath: string;
  directory: string;
  content: string;
  bytes: number;
  estimatedTokens: number;
  applied: boolean;
  reason: string;
  order: number;
  bestEffort: boolean;
}

export interface Instruction {
  source: string;
  line: number;
  text: string;
  normalized: string;
  polarity: "positive" | "negative" | "neutral";
  tokens: string[];
}

export interface FindingLocation {
  path: string;
  line?: number;
}

export interface Finding {
  ruleId: string;
  severity: Severity;
  title: string;
  message: string;
  locations: FindingLocation[];
  fingerprint: string;
}

export interface ProfileResult {
  agent: AgentName;
  bestEffort: boolean;
  sources: SourceFile[];
  effectiveSources: SourceFile[];
}

export interface AnalysisResult {
  schemaVersion: "1.0";
  tool: {
    name: "agentwhy";
    version: string;
  };
  root: ".";
  target: string;
  generatedAt: string;
  profiles: ProfileResult[];
  instructions: Instruction[];
  findings: Finding[];
  summary: {
    agents: number;
    sourcesFound: number;
    sourcesApplied: number;
    estimatedTokens: number;
    errors: number;
    warnings: number;
    notes: number;
  };
}

export interface AnalyzeOptions {
  root: string;
  target: string;
  agents: AgentName[];
  budgetBytes?: number;
  generatedAt?: string;
}
