// lib/blocking-rules.ts
// Deployment gates: vulnerability classes severe enough that their mere
// presence blocks deployment, independent of the numeric score. This is
// deliberately a data table, not a chain of if-statements — adding a new
// gate means adding an entry to BLOCKING_RULES, nothing else.
//
// Provider-agnostic: matches purely on a finding's normalized category
// text (via lib/findings.ts's normalizeCategory), so it works the same
// regardless of which LLM produced the finding or how it phrased the
// category ("SQL Injection", "sql-injection", "SQL Injection / ORM
// Bypass" all match the same rule).
//
// Matching is deliberately severity-independent (see the
// "Severity-independence" tests below) — an agent that under-rates a real
// SQL injection as "low" must still gate. What it is NOT independent of
// is *what the category is actually naming*. Agents sometimes phrase a
// finding as "Primary Label / elaboration" (e.g. "SQL Injection /
// Unparameterized Query"), where everything after the "/" is a
// descriptive aside about the same, already-identified issue — but that
// aside can itself mention a blocking term in passing (e.g. "Type
// mismatch / SQL injection risk via type coercion", a type-safety
// nitpick, not an injection vulnerability). Matching only the primary
// (pre-"/") segment keeps every real BLOCK decision (the term always
// leads when it's the actual finding) while rejecting findings that
// merely reference a blocking term as a side note.

import { NormalizedFinding, normalizeCategory } from "./findings";

export interface BlockingRule {
  id: string;
  label: string;
  // Plain-language phrases. A finding matches this rule if its normalized
  // category contains ANY trigger as a whole-word/phrase substring within
  // the category's primary segment (see primaryCategorySegment below).
  triggers: string[];
}

export const BLOCKING_RULES: BlockingRule[] = [
  {
    id: "sql-injection",
    label: "SQL Injection",
    triggers: ["sql injection"],
  },
  {
    id: "remote-code-execution",
    label: "Remote Code Execution",
    triggers: ["remote code execution", "rce", "command injection", "arbitrary code execution", "code injection"],
  },
  {
    id: "hardcoded-secret",
    label: "Hardcoded Secret",
    triggers: [
      "hardcoded secret",
      "hardcoded api key",
      "hardcoded credential",
      "hardcoded password",
      "hardcoded token",
      "exposed secret",
      "exposed api key",
      "exposed credential",
    ],
  },
  {
    id: "authentication-bypass",
    label: "Authentication Bypass",
    triggers: ["authentication bypass", "auth bypass", "broken authentication", "missing authentication", "unauthenticated access"],
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface CompiledTrigger {
  rule: BlockingRule;
  regex: RegExp;
}

function compileRules(rules: BlockingRule[]): CompiledTrigger[] {
  return rules.flatMap((rule) =>
    rule.triggers.map((trigger) => ({
      rule,
      regex: new RegExp(`\\b${escapeRegex(trigger.trim().toLowerCase()).replace(/\s+/g, "\\s+")}\\b`),
    }))
  );
}

const COMPILED_TRIGGERS = compileRules(BLOCKING_RULES);

// A category of "Primary Label / elaboration" only names one thing: the
// primary label. Everything after the first "/" is a descriptive aside,
// not a second classification, so it's excluded from matching. A
// category with no "/" is used as-is.
function primaryCategorySegment(category: string): string {
  const slashIndex = category.indexOf("/");
  return slashIndex === -1 ? category : category.slice(0, slashIndex);
}

// Which rule (if any) a finding's category matches. Exported so callers
// can explain *why* something was gated, not just that it was.
export function matchBlockingRule(
  finding: Pick<NormalizedFinding, "category">,
  compiled: CompiledTrigger[] = COMPILED_TRIGGERS
): BlockingRule | null {
  const normalized = normalizeCategory(primaryCategorySegment(finding.category));
  const hit = compiled.find((t) => t.regex.test(normalized));
  return hit ? hit.rule : null;
}

export function isBlockingFinding(finding: Pick<NormalizedFinding, "category">): boolean {
  return matchBlockingRule(finding) !== null;
}

// Findings whose category matches a blocking rule — these must force the
// verdict to BLOCK regardless of the numeric score.
//
// Deduplicated by matched *rule*, not by finding: mergeFindings() can
// correctly leave two same-category findings as separate entries (e.g.
// two agents attributing the same class of issue to lines far enough
// apart that they're kept distinct for scoring purposes — each real
// occurrence should still count toward the score). But for gate
// *reporting*, two findings that both match "sql-injection" are the same
// gate, not two gates. Without this, the verdict-forcing check itself is
// unaffected (any match already forces BLOCK), but the banner/summary
// text built from this list would read "2 mandatory deployment gates
// (sql-injection, sql-injection)" — a redundant, non-deterministic-looking
// count that can vary between otherwise-equivalent analyses purely
// because of how many agents happened to flag the same category. Keeping
// the first match per rule id works because `findings` is already
// severity-then-confidence sorted by mergeFindings, so the representative
// kept for each gate is the most severe/confident one reported.
export function findBlockingFindings(findings: NormalizedFinding[]): NormalizedFinding[] {
  const seenRuleIds = new Set<string>();
  const deduped: NormalizedFinding[] = [];

  for (const finding of findings) {
    const rule = matchBlockingRule(finding);
    if (!rule || seenRuleIds.has(rule.id)) continue;
    seenRuleIds.add(rule.id);
    deduped.push(finding);
  }

  return deduped;
}
