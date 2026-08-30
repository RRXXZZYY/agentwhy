import type { Severity } from "./types.js";

export interface RuleDefinition {
  id: string;
  defaultSeverity: Severity;
  name: string;
  description: string;
}

export const RULES: RuleDefinition[] = [
  { id: "AW001", defaultSeverity: "warning", name: "instruction-conflict", description: "Opposite-polarity instructions share most key terms across applied sources." },
  { id: "AW002", defaultSeverity: "note", name: "duplicate-instruction", description: "The same normalized instruction appears in multiple applied sources." },
  { id: "AW003", defaultSeverity: "warning", name: "broken-reference", description: "A local Markdown reference is missing or resolves outside the selected root." },
  { id: "AW004", defaultSeverity: "warning", name: "budget-risk", description: "The effective instruction chain exceeds the configured byte budget." },
  { id: "AW005", defaultSeverity: "error", name: "secret-shaped-value", description: "A secret-shaped value appears in an applied instruction file; the value is never emitted." },
  { id: "AW006", defaultSeverity: "note", name: "shadowed-file", description: "A file is ignored because a higher-precedence sibling wins in the same directory." },
  { id: "AW007", defaultSeverity: "warning", name: "empty-source", description: "An instruction candidate is empty and skipped during resolution." },
];
