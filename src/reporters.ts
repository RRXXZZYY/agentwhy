import type { AnalysisResult, Finding, Severity } from "./types.js";
import { RULES } from "./rules.js";

const REDACTION_PATTERNS: RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /(\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*['\"]?)[A-Za-z0-9_./+=-]{16,}/gi,
];

function redact(text: string): string {
  let output = text;
  for (const pattern of REDACTION_PATTERNS) {
    output = output.replace(pattern, "[REDACTED]");
  }
  return output;
}

export function publicResult(result: AnalysisResult): Record<string, unknown> {
  return {
    schemaVersion: result.schemaVersion,
    tool: result.tool,
    root: result.root,
    target: result.target,
    generatedAt: result.generatedAt,
    profiles: result.profiles.map((profile) => ({
      agent: profile.agent,
      bestEffort: profile.bestEffort,
      sources: profile.sources.map((source) => ({
        agent: source.agent,
        path: source.path,
        directory: source.directory,
        bytes: source.bytes,
        estimatedTokens: source.estimatedTokens,
        applied: source.applied,
        reason: source.reason,
        order: source.order,
        bestEffort: source.bestEffort,
      })),
      effectiveSources: profile.effectiveSources.map((source) => source.path),
    })),
    instructions: result.instructions.map((instruction) => ({
      source: instruction.source,
      line: instruction.line,
      text: redact(instruction.text),
      polarity: instruction.polarity,
    })),
    findings: result.findings,
    summary: result.summary,
  };
}

function symbol(severity: Severity): string {
  return severity === "error" ? "x" : severity === "warning" ? "!" : "i";
}

export function renderPretty(result: AnalysisResult): string {
  const lines: string[] = [];
  lines.push(`AgentWhy ${result.tool.version}  target: ${result.target}`);
  lines.push("".padEnd(Math.min(78, Math.max(34, result.target.length + 28)), "─"));

  for (const profile of result.profiles) {
    const label = profile.bestEffort ? `${profile.agent} (best-effort)` : `${profile.agent} (documented)`;
    lines.push(`\n${label}`);
    if (profile.sources.length === 0) {
      lines.push("  no instruction sources found");
      continue;
    }
    for (const source of profile.sources) {
      const marker = source.applied ? "●" : "○";
      lines.push(`  ${marker} ${source.path}  ${source.estimatedTokens} est. tokens`);
      lines.push(`    ${source.reason}`);
    }
  }

  lines.push("\nFindings");
  if (result.findings.length === 0) {
    lines.push("  ✓ No findings.");
  } else {
    for (const item of result.findings) {
      lines.push(`  [${symbol(item.severity)}] ${item.ruleId} ${item.title}`);
      lines.push(`      ${item.message}`);
      for (const location of item.locations.slice(0, 3)) {
        lines.push(`      ↳ ${location.path}${location.line ? `:${location.line}` : ""}`);
      }
      if (item.locations.length > 3) lines.push(`      ↳ +${item.locations.length - 3} more`);
    }
  }

  const summary = result.summary;
  lines.push(`\n${summary.sourcesApplied}/${summary.sourcesFound} sources applied · ~${summary.estimatedTokens} tokens · ${summary.errors} errors · ${summary.warnings} warnings · ${summary.notes} notes`);
  return lines.join("\n");
}

export function renderJson(result: AnalysisResult): string {
  return `${JSON.stringify(publicResult(result), null, 2)}\n`;
}

function sarifLevel(severity: Severity): "error" | "warning" | "note" {
  return severity;
}

export function renderSarif(result: AnalysisResult): string {
  const document = {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [{
      tool: {
        driver: {
          name: "AgentWhy",
          version: result.tool.version,
          informationUri: "https://github.com/RRXXZZYY/agentwhy",
          rules: RULES.map((rule) => ({
            id: rule.id,
            name: rule.name,
            shortDescription: { text: rule.description },
            defaultConfiguration: { level: sarifLevel(rule.defaultSeverity) },
          })),
        },
      },
      results: result.findings.map((item) => ({
        ruleId: item.ruleId,
        level: sarifLevel(item.severity),
        message: { text: item.message },
        locations: item.locations.map((location) => ({
          physicalLocation: {
            artifactLocation: { uri: location.path },
            ...(location.line ? { region: { startLine: location.line } } : {}),
          },
        })),
        partialFingerprints: { agentwhyFingerprint: item.fingerprint },
      })),
    }],
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function severityClass(severity: Severity): string {
  return severity === "error" ? "danger" : severity === "warning" ? "warn" : "note";
}

export function renderHtml(result: AnalysisResult): string {
  const profileCards = result.profiles.map((profile) => {
    const sources = profile.sources.length === 0
      ? `<div class="empty">No instruction sources found</div>`
      : profile.sources.map((source, index) => `
        <div class="source ${source.applied ? "active" : "muted"}">
          <div class="rail"><span>${source.applied ? index + 1 : "–"}</span></div>
          <div class="source-body">
            <div class="source-title"><code>${escapeHtml(source.path)}</code><span class="status">${source.applied ? "APPLIED" : "IGNORED"}</span></div>
            <div class="reason">${escapeHtml(source.reason)}</div>
            <div class="meter"><i style="width:${Math.min(100, Math.max(3, source.estimatedTokens / 20))}%"></i></div>
            <div class="meta">${source.bytes.toLocaleString("en-US")} bytes · ~${source.estimatedTokens.toLocaleString("en-US")} tokens</div>
          </div>
        </div>`).join("");
    return `<section class="profile">
      <div class="profile-head"><h2>${escapeHtml(profile.agent)}</h2><span class="badge ${profile.bestEffort ? "experimental" : "documented"}">${profile.bestEffort ? "BEST-EFFORT" : "DOCUMENTED"}</span></div>
      ${sources}
    </section>`;
  }).join("");

  const findingCards = result.findings.length === 0
    ? `<div class="all-clear"><span>✓</span><strong>No findings</strong><small>The selected instruction chain passed every deterministic check.</small></div>`
    : result.findings.map((item) => `
      <article class="finding ${severityClass(item.severity)}" data-severity="${item.severity}">
        <div class="finding-icon">${symbol(item.severity)}</div>
        <div><div class="finding-title"><code>${item.ruleId}</code> ${escapeHtml(item.title)}</div>
        <p>${escapeHtml(item.message)}</p>
        <div class="locations">${item.locations.map((location) => `<code>${escapeHtml(location.path)}${location.line ? `:${location.line}` : ""}</code>`).join("")}</div></div>
      </article>`).join("");

  const safeData = JSON.stringify(publicResult(result)).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><title>AgentWhy · ${escapeHtml(result.target)}</title>
<style>
:root{--bg:#091019;--panel:#111c28;--panel2:#0d1722;--line:#26394b;--text:#e9f0f6;--muted:#91a4b7;--cyan:#57d4e5;--lime:#a7f06c;--warn:#ffbd66;--danger:#ff6d7a;--note:#8e9dff}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 85% 0,#153447 0,transparent 34%),var(--bg);color:var(--text);font:14px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1180px;margin:auto;padding:54px 30px 80px}header{display:grid;grid-template-columns:1fr auto;gap:28px;align-items:end;margin-bottom:30px}.eyebrow{color:var(--cyan);font:700 12px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.16em;text-transform:uppercase}h1{font-size:clamp(36px,6vw,72px);line-height:.95;letter-spacing:-.055em;margin:14px 0 16px;max-width:700px}h1 span{color:var(--muted)}.target{display:inline-flex;gap:8px;align-items:center;background:#071018;border:1px solid var(--line);border-radius:999px;padding:9px 14px;color:var(--muted)}code{font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}.score{min-width:250px;background:linear-gradient(145deg,#142331,#0a121b);border:1px solid var(--line);border-radius:18px;padding:20px}.score-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:13px}.score-grid div{background:#0a141e;border-radius:10px;padding:11px}.score b{font-size:24px;display:block}.score small,.meta,.reason,.empty{color:var(--muted)}.layout{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(330px,.85fr);gap:24px}.column>h2{font-size:12px;color:var(--muted);letter-spacing:.14em;text-transform:uppercase;margin:0 0 12px}.profile{background:color-mix(in srgb,var(--panel) 92%,transparent);border:1px solid var(--line);border-radius:16px;padding:18px;margin-bottom:14px}.profile-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:15px}.profile-head h2{font-size:19px;margin:0;text-transform:capitalize}.badge,.status{font:700 10px ui-monospace,monospace;letter-spacing:.08em;padding:5px 8px;border-radius:999px}.documented{color:var(--lime);background:#19301f}.experimental{color:var(--warn);background:#392916}.source{display:grid;grid-template-columns:28px 1fr;position:relative}.source+.source{margin-top:13px}.rail{display:flex;justify-content:center}.rail:after{content:"";position:absolute;width:1px;background:var(--line);top:24px;bottom:-14px;left:14px}.source:last-child .rail:after{display:none}.rail span{z-index:1;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--cyan);color:#061319;font:bold 11px ui-monospace,monospace}.source.muted .rail span{background:#223443;color:#72889b}.source-body{padding:0 0 2px 8px}.source-title{display:flex;justify-content:space-between;gap:10px;align-items:center}.source-title code{color:#d6f8fc}.status{color:var(--lime);background:#19301f}.muted .status{color:var(--muted);background:#1b2935}.reason{font-size:12px;margin-top:3px}.meter{height:3px;background:#1c2b38;border-radius:10px;margin:11px 0 6px;overflow:hidden}.meter i{display:block;height:100%;background:linear-gradient(90deg,var(--cyan),var(--lime))}.finding{display:grid;grid-template-columns:32px 1fr;gap:12px;background:var(--panel2);border:1px solid var(--line);border-left:3px solid var(--note);border-radius:12px;padding:15px;margin-bottom:10px}.finding.warn{border-left-color:var(--warn)}.finding.danger{border-left-color:var(--danger)}.finding-icon{width:28px;height:28px;display:grid;place-items:center;border-radius:8px;background:#252c55;color:var(--note);font-weight:900}.warn .finding-icon{background:#3c2b17;color:var(--warn)}.danger .finding-icon{background:#3a1b25;color:var(--danger)}.finding-title{font-weight:750}.finding-title code{color:var(--cyan);margin-right:6px}.finding p{color:var(--muted);margin:5px 0 10px;font-size:13px}.locations{display:flex;gap:5px;flex-wrap:wrap}.locations code{background:#071018;border:1px solid #203243;padding:4px 7px;border-radius:6px;color:#b8c8d6}.all-clear{display:flex;flex-direction:column;align-items:center;text-align:center;border:1px solid #244b31;background:#101e18;border-radius:16px;padding:40px}.all-clear span{font-size:36px;color:var(--lime)}.all-clear small{color:var(--muted);max-width:260px;margin-top:4px}footer{display:flex;justify-content:space-between;gap:20px;color:var(--muted);margin-top:26px;padding-top:18px;border-top:1px solid var(--line);font-size:12px}@media(max-width:820px){header,.layout{grid-template-columns:1fr}.score{min-width:0}main{padding:34px 18px 60px}}@media print{body{background:#fff;color:#10151a}.profile,.finding,.score{break-inside:avoid}}
</style></head><body><main>
<header><div><div class="eyebrow">Instruction provenance, made visible</div><h1>Why did my agent <span>do that?</span></h1><div class="target">target <code>${escapeHtml(result.target)}</code></div></div>
<div class="score"><div class="eyebrow">Resolution summary</div><div class="score-grid"><div><b>${result.summary.sourcesApplied}</b><small>applied</small></div><div><b>${result.summary.warnings}</b><small>warnings</small></div><div><b>~${result.summary.estimatedTokens}</b><small>tokens</small></div></div></div></header>
<div class="layout"><div class="column"><h2>Instruction stack</h2>${profileCards}</div><div class="column"><h2>Potential surprises</h2>${findingCards}</div></div>
<footer><span>Generated locally by AgentWhy ${escapeHtml(result.tool.version)} · no repository content uploaded</span><span>${escapeHtml(result.generatedAt)}</span></footer>
</main><script type="application/json" id="agentwhy-data">${safeData}</script></body></html>`;
}
