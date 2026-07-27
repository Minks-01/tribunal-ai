// lib/findings.ts
// Shared, provider-agnostic finding normalization and merging.
//
// This module knows nothing about any specific LLM — it operates purely
// on the Finding/AgentResult shapes defined in lib/agents.ts. It is the
// single source of truth for "are these two findings the same issue?",
// used both to dedupe a single agent's own findings (vote-validator.ts)
// and to merge corroborating findings across agents into one normalized
// list that the score, verdict, and Executive Summary all read from.

import { AgentResult, AgentRole, Finding, FindingSeverity } from "./agents";

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

// Canonical form for comparing categories: "SQL Injection", "sql-injection",
// and "sql_injection" must all resolve to the same key.
export function normalizeCategory(category: string): string {
  return category
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

// ─── Per-agent dedup ────────────────────────────────────────────────────────
// An agent occasionally reports the exact same issue twice (a repetition
// artifact). This key is intentionally strict — category, description,
// AND location must all match — because two *different* findings from
// the same agent can legitimately share a category and line (e.g. two
// distinct query-inefficiency notes on the same query).

function strictFindingKey(f: Pick<Finding, "category" | "description" | "line">): string {
  const category = normalizeCategory(f.category);
  const description = normalizeText(f.description);
  const location = typeof f.line === "number" ? `line:${f.line}` : "no-line";
  return `${category}|${location}|${description}`;
}

export function dedupeFindings(findings: Finding[]): { findings: Finding[]; removedCount: number } {
  const seen = new Set<string>();
  const deduped: Finding[] = [];
  let removedCount = 0;

  for (const f of findings) {
    const key = strictFindingKey(f);
    if (seen.has(key)) {
      removedCount++;
      continue;
    }
    seen.add(key);
    deduped.push(f);
  }

  return { findings: deduped, removedCount };
}

// ─── Cross-agent merge ──────────────────────────────────────────────────────
// Independent corroboration of the same issue — by multiple agents, or by
// one agent mentioning it more than once — collapses into a single
// normalized finding. This is the single source of truth the score,
// verdict, and Executive Summary all read from, so it must never leave a
// visible duplicate behind.
//
// Two findings are the same issue when they share a normalized category
// ("SQL Injection" and "sql-injection" are the same) AND a location.
// Different agents (and even the same agent, across two mentions) don't
// always cite the exact same line for what is clearly the same defect —
// one might point at where a resource is opened, another at where it's
// used — so "location" allows a small tolerance rather than requiring an
// exact line match. Genuinely distinct occurrences of the same category
// far apart in the file (e.g. two separate SQL injection points) stay
// separate. Without a line on either side, fall back to requiring the
// description to match, so unrelated same-category findings aren't
// merged speculatively.

const LINE_PROXIMITY_TOLERANCE = 2;

function isSameIssue(a: NormalizedFinding, b: Finding): boolean {
  if (normalizeCategory(a.category) !== normalizeCategory(b.category)) return false;

  if (typeof a.line === "number" && typeof b.line === "number") {
    return Math.abs(a.line - b.line) <= LINE_PROXIMITY_TOLERANCE;
  }

  return normalizeText(a.description) === normalizeText(b.description);
}

export interface NormalizedFinding extends Finding {
  sourceAgents: AgentRole[];
}

export function mergeFindings(
  agents: Pick<AgentResult, "role" | "available" | "findings">[]
): NormalizedFinding[] {
  const merged: NormalizedFinding[] = [];

  for (const agent of agents) {
    if (!agent.available) continue;

    for (const finding of agent.findings) {
      const existing = merged.find((m) => isSameIssue(m, finding));

      if (!existing) {
        merged.push({ ...finding, sourceAgents: [agent.role] });
        continue;
      }

      if (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[existing.severity]) {
        existing.severity = finding.severity;
        existing.description = finding.description;
        existing.category = finding.category;
      }
      existing.confidence = Math.max(existing.confidence, finding.confidence);
      if (existing.line === undefined && finding.line !== undefined) {
        existing.line = finding.line;
      }
      if (!existing.sourceAgents.includes(agent.role)) {
        existing.sourceAgents.push(agent.role);
      }
    }
  }

  return merged.sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence
  );
}
