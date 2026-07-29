// lib/vote-validator.ts
// Evidence-first vote validation.
// The AI provides evidence (findings). This module independently derives severity
// from two signals (AI-reported severity + deterministic pattern matching on description),
// then validates the agent's vote against the evidence. Always conservative.

import {
  AgentResult,
  AgentVote,
  Finding,
  FindingSeverity,
  AgentRole,
  AuditEvent,
} from "./agents";
import { dedupeFindings } from "./findings";

// ─── Severity numeric mapping ───────────────────────────────────────────────

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

const VOTE_RANK: Record<AgentVote, number> = {
  SAFE: 1,
  CAUTION: 2,
  CRITICAL: 3,
};

const VALID_SEVERITIES = new Set<string>(["low", "medium", "high", "critical"]);
const VALID_VOTES = new Set<string>(["SAFE", "CAUTION", "CRITICAL"]);

// ─── Pattern rules ──────────────────────────────────────────────────────────
// Each rule: [regex, derivedSeverity, applicableRoles]
// Roles: "*" means universal. Otherwise list specific roles.
// Patterns use contextual/co-occurrence matching — NOT loose keywords.

type Rule = [RegExp, FindingSeverity, (AgentRole | "*")[]];

const RULES: Rule[] = [
  // ── Universal Critical ──
  // Bidirectional: "hardcoded API key" OR "API key is hardcoded"
  [
    /\b(?:hardcoded|exposed|plaintext|clear-?text)\b.{0,20}\b(?:password|secret|api[\s.]?key|credential|private\.?key|token)\b|\b(?:password|secret|api[\s.]?key|credential|private\.?key|token)\b.{0,20}\b(?:hardcoded|exposed|plaintext|clear-?text)\b/i,
    "critical",
    ["*"],
  ],
  // SQL injection: must describe actual vulnerability, not prevention
  [/\b(?:detected|vulnerable to|contains|allows?|has|exposes?|susceptible to|prone to|suffers from)\b.{0,40}\bsql injection\b/i, "critical", ["*"]],
  // Command injection: must describe actual vulnerability
  [/\b(?:detected|vulnerable to|contains|allows?|has|exposes?|susceptible to|prone to|suffers from)\b.{0,40}\bcommand injection\b/i, "critical", ["*"]],
  // eval() call — unambiguous code pattern
  [/eval\s*\(/i, "critical", ["*"]],
  // document.write with unsafe input
  [/document\.write\s*\(.{0,60}(?:user|input|untrusted|unsafe|variable)/i, "critical", ["*"]],
  // innerHTML with unsafe assignment
  [/innerHTML\s*=.{0,60}(?:user|input|untrusted|unsafe|variable)/i, "critical", ["*"]],
  // Missing auth: bidirectional, requires endpoint context
  [
    /\b(?:missing|lacks?|without|no)\b.{0,15}\bauth(?:entication|orization)?\b.{0,30}\b(?:endpoint|route|api|handler|page|on|at|allows|permits)\b|\b(?:endpoint|route|api|handler|page).{0,30}\b(?:missing|lacks?|without|no)\b.{0,15}\bauth(?:entication|orization)?\b/i,
    "critical",
    ["*"],
  ],
  // Unauthenticated access: requires permissive verb, not prevention context
  [/\b(?:allows?|permits?|enables?|grants?|has|exposes?)\b.{0,20}\bunauthenticated\b.{0,20}\b(?:access|request|endpoint|route|api)\b/i, "critical", ["*"]],

  // ── Security Sentinel ──
  [/\bxss\b|\bcross[-\s]?site[-\s]?scripting\b/i, "high", ["security-sentinel"]],
  [/\bcsrf\b|\bcross[-\s]?site[-\s]?request[-\s]?forgery\b/i, "high", ["security-sentinel"]],
  [/\bpath traversal\b|\bdirectory traversal\b/i, "high", ["security-sentinel"]],
  [/\bssrf\b|\bserver[-\s]?side[-\s]?request[-\s]?forgery\b/i, "high", ["security-sentinel"]],
  [/\bopen redirect\b/i, "high", ["security-sentinel"]],
  [/\bweak crypto\b|\bmd5\b|\bsha1\b|\bno salt\b/i, "high", ["security-sentinel"]],
  [/\boverly permissive cors\b/i, "medium", ["security-sentinel"]],
  [/\bsensitive data exposure\b|\bpii\b|\blogs.*\bsensitive\b/i, "high", ["security-sentinel"]],

  // ── Bug Hunter ──
  [/\bnull dereference\b|\bundefined dereference\b/i, "high", ["bug-hunter"]],
  [/\brace condition\b/i, "high", ["bug-hunter"]],
  [/\bmissing guard\b|\bno guard\b/i, "medium", ["bug-hunter"]],
  [/\bmissing error handling\b|\bno try\/catch\b|\bunhandled rejection\b/i, "medium", ["bug-hunter"]],
  [/\btype mismatch\b|\bunsafe cast\b/i, "medium", ["bug-hunter"]],
  [/\boff[-\s]?by[-\s]?one\b/i, "medium", ["bug-hunter"]],
  [/\binfinite loop\b/i, "high", ["bug-hunter"]],

  // ── Performance Architect ──
  [/\bmemory leak\b/i, "high", ["performance-architect"]],
  [/\bunclosed connection\b/i, "high", ["performance-architect"]],
  [/\bn\+1 query\b|\bn plus one\b/i, "high", ["performance-architect"]],
  [/\bblocking.*\bsync\b|\bsync.*\bblocking\b/i, "high", ["performance-architect"]],
  [/\bo\(n²\)\b|\bquadratic\b|\bnested loop\b/i, "high", ["performance-architect"]],
  [/\bunbounded recursion\b/i, "high", ["performance-architect"]],
  [/\bredundant computation\b|\bmissing cache\b/i, "medium", ["performance-architect"]],
];

// ─── Helpers ────────────────────────────────────────────────────────────────

function maxSeverity(a: FindingSeverity | null, b: FindingSeverity | null): FindingSeverity | null {
  if (!a) return b;
  if (!b) return a;
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

function maxVote(a: AgentVote | null, b: AgentVote | null): AgentVote | null {
  if (!a) return b;
  if (!b) return a;
  return VOTE_RANK[a] >= VOTE_RANK[b] ? a : b;
}

function deriveSeverityFromDescription(description: string, role: AgentRole): FindingSeverity | null {
  let best: FindingSeverity | null = null;

  for (const [regex, severity, roles] of RULES) {
    const applies = roles.includes("*") || roles.includes(role);
    if (!applies) continue;
    if (regex.test(description)) {
      best = maxSeverity(best, severity);
    }
  }

  return best;
}

// ─── Per-finding validation ─────────────────────────────────────────────────

interface ValidatedFinding {
  finding: Finding;
  effectiveSeverity: FindingSeverity;
  auditEvents: AuditEvent[];
}

function validateFinding(finding: unknown, role: AgentRole): ValidatedFinding {
  const events: AuditEvent[] = [];

  // Coerce to Finding shape (defensive — AI may return malformed objects)
  const f = finding as Partial<Finding>;
  const description = String(f.description ?? "").trim();
  const rawSeverity = String(f.severity ?? "").trim().toLowerCase();

  // ── Signal A: AI-reported severity ──
  let signalA: FindingSeverity | null = null;
  if (VALID_SEVERITIES.has(rawSeverity)) {
    signalA = rawSeverity as FindingSeverity;
  } else {
    events.push({
      type: "MALFORMED_SEVERITY",
      message: `AI reported invalid severity "${rawSeverity}". Falling back to pattern matcher.`,
    });
  }

  // ── Signal B: Deterministic pattern match on description ──
  const signalB = deriveSeverityFromDescription(description, role);

  // ── Merge: always conservative ──
  let effectiveSeverity = maxSeverity(signalA, signalB);

  if (!effectiveSeverity) {
    // Both signals failed. Default to medium (safe default) and audit.
    effectiveSeverity = "medium";
    events.push({
      type: "NO_SEVERITY_DERIVED",
      message: `No severity could be derived for finding: "${description.slice(0, 80)}...". Defaulted to medium.`,
    });
  } else if (signalB && signalA && SEVERITY_RANK[signalB] > SEVERITY_RANK[signalA]) {
    events.push({
      type: "SEVERITY_ESCALATED",
      message: `Pattern matcher found ${signalB} evidence; AI reported ${signalA}. Elevated to ${effectiveSeverity}.`,
    });
  }

  // Reconstruct a clean Finding with validated severity
  const cleanFinding: Finding = {
    severity: effectiveSeverity,
    category: String(f.category ?? "unknown"),
    description,
    line: typeof f.line === "number" ? f.line : undefined,
    confidence: typeof f.confidence === "number" ? Math.max(0, Math.min(1, f.confidence)) : 0.5,
  };

  return { finding: cleanFinding, effectiveSeverity, auditEvents: events };
}

// ─── Per-agent vote derivation ────────────────────────────────────────────────

function deriveVoteFromFindings(findings: Finding[]): AgentVote {
  const hasCritical = findings.some((f) => f.severity === "critical");
  const hasHigh = findings.some((f) => f.severity === "high");
  const mediumCount = findings.filter((f) => f.severity === "medium").length;

  if (hasCritical) return "CRITICAL";
  if (hasHigh) return "CAUTION";
  if (mediumCount >= 2) return "CAUTION";
  return "SAFE";
}

// ─── Public API ─────────────────────────────────────────────────────────────

export function validateVote(agent: AgentResult): AgentResult {
  const events: AuditEvent[] = [];

  // ── Validate findings ──
  const rawValidatedFindings: Finding[] = [];
  for (const rawFinding of agent.findings) {
    const validated = validateFinding(rawFinding, agent.role);
    rawValidatedFindings.push(validated.finding);
    events.push(...validated.auditEvents);
  }

  // ── Deduplicate ──
  const { findings: validatedFindings, removedCount } = dedupeFindings(rawValidatedFindings);
  if (removedCount > 0) {
    events.push({
      type: "DUPLICATE_FINDING_REMOVED",
      message: `Removed ${removedCount} duplicate finding${removedCount > 1 ? "s" : ""} reported more than once.`,
    });
  }

  // ── Signal A: AI-reported vote ──
  const rawVote = String(agent.vote ?? "").trim();
  let signalA: AgentVote | null = null;
  if (VALID_VOTES.has(rawVote)) {
    signalA = rawVote as AgentVote;
  } else {
    events.push({
      type: "MALFORMED_VOTE",
      message: `AI reported invalid vote "${rawVote}". Deriving vote from evidence instead.`,
    });
  }

  // ── Signal B: Evidence-based vote ──
  const signalB = deriveVoteFromFindings(validatedFindings);

  // ── Merge ──
  // Escalation stays conservative in the direction it always was: if the
  // evidence demands a stricter vote than the AI reported, the evidence
  // wins (VOTE_ESCALATED, unchanged below).
  //
  // CRITICAL is the one exception to "AI's own claim can stand as-is": a
  // CRITICAL vote is the trigger for a hard downstream consequence (it
  // floors the deployment verdict at Review Required, see
  // lib/consensus.ts), so it must be evidence-backed rather than taken on
  // the model's word alone. If the AI claims CRITICAL but this agent's own
  // findings carry no critical-severity evidence, the claim is capped to
  // what the evidence actually supports (VOTE_CAPPED). Every other vote
  // level is unaffected by this cap.
  let validatedVote: AgentVote;
  if (signalA === "CRITICAL" && signalB !== "CRITICAL") {
    validatedVote = signalB;
    events.push({
      type: "VOTE_CAPPED",
      message: `AI reported CRITICAL, but no critical-severity finding backs it. Capped to ${signalB}.`,
    });
  } else {
    // signalB is guaranteed non-null, so maxVote always returns a valid vote here.
    validatedVote = maxVote(signalA, signalB) as AgentVote;

    if (signalA && VOTE_RANK[validatedVote] > VOTE_RANK[signalA]) {
      events.push({
        type: "VOTE_ESCALATED",
        message: `Evidence demands ${signalB}; AI reported ${signalA}. Vote escalated to ${validatedVote}.`,
      });
    }
  }

  return {
    ...agent,
    findings: validatedFindings,
    originalVote: signalA ?? undefined,
    vote: validatedVote,
    auditEvents: events,
  };
}
