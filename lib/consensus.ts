// lib/consensus.ts
// Consensus engine: turns each agent's findings into a single deterministic
// score and verdict. Provider-agnostic — operates only on the normalized
// Finding/AgentResult shapes from lib/agents.ts, so it works the same
// regardless of which LLM produced the findings.
//
// Score, verdict, the Executive Summary, and the agent cards all read from
// the same `uniqueFindings` list (cross-agent merged via lib/findings.ts),
// so counts and severities can never drift out of sync between them.

import { AgentResult, AgentVote, AgentRole, FindingSeverity, AGENTS } from "./agents";
import { mergeFindings, NormalizedFinding } from "./findings";
import { findBlockingFindings } from "./blocking-rules";
import { PanelAgreement, derivePanelAgreement, describePanelAgreement } from "./panel-agreement";
import { DECISION_THRESHOLDS } from "./score-thresholds";

export type Decision = "DEPLOY" | "REVIEW" | "BLOCK";

export interface ConsensusResult {
  decision: Decision;
  score: number; // 0-100 — code quality, calculated independently of the verdict
  summary: string;
  overrideWarnings: string[];
  agentVotes: Record<AgentRole, AgentVote | "UNAVAILABLE">;
  reasoning: string;
  isPartialEvidence: boolean;
  partialWarning?: string;
  unavailableAgents: AgentRole[];
  uniqueFindings: NormalizedFinding[]; // single source of truth for score + Executive Summary
  blockingFindings: NormalizedFinding[]; // findings that forced the verdict to BLOCK, if any
  voteFloorApplied: boolean; // true when a validated CRITICAL vote floored an otherwise-DEPLOY verdict to REVIEW
  // Transparency signal only — how much the three specialists' votes agreed.
  // Computed from agent.vote/available alone; never read by score, verdict,
  // blocking rules, or the vote floor above. See lib/panel-agreement.ts.
  panelAgreement: PanelAgreement;
  panelAgreementReason: string;
}

// Weighted, deterministic scoring model — no hardcoded outcome values.
// Start at 100 and subtract per finding by severity; clamp to [0, 100].
const SEVERITY_PENALTY: Record<FindingSeverity, number> = {
  critical: -30,
  high: -15,
  medium: -5,
  low: -2,
};
const SCORE_START = 100;

function scoreFromFindings(findings: NormalizedFinding[]): number {
  const raw = findings.reduce((score, f) => score + SEVERITY_PENALTY[f.severity], SCORE_START);
  return Math.max(0, Math.min(100, raw));
}

// The score is purely a function of the findings and always stands on its
// own as a code-quality signal. The verdict, however, is not purely a
// function of the score: certain vulnerability classes (lib/blocking-rules.ts)
// act as deployment gates and force BLOCK regardless of how high the
// score is. This keeps the two concerns explicit — score explains code
// quality, verdict explains deployment safety.
function decisionFromScore(score: number): Decision {
  if (score >= DECISION_THRESHOLDS.DEPLOY) return "DEPLOY";
  if (score >= DECISION_THRESHOLDS.REVIEW) return "REVIEW";
  return "BLOCK";
}

// "Validated" is the operative word: lib/vote-validator.ts guarantees
// agent.vote is only ever CRITICAL when backed by an actual critical-severity
// finding from that agent (see VOTE_CAPPED there), so this check can trust
// agent.vote at face value rather than re-deriving evidence itself.
function hasCriticalVote(agents: AgentResult[]): boolean {
  return agents.some((a) => a.available && a.vote === "CRITICAL");
}

// Architectural invariant: deterministic deployment gates are the only
// mechanism that can ever produce BLOCK. An evidence-backed CRITICAL
// specialist vote can floor DEPLOY to REVIEW, but it never overrides a gate
// and never produces BLOCK on its own. Objective deployment policy (fixed,
// auditable rules) and specialist judgement (advisory, evidence-checked)
// are kept as two distinct signals that combine in one direction only.
function decideVerdict(
  score: number,
  blockingFindings: NormalizedFinding[],
  agents: AgentResult[]
): { decision: Decision; voteFloorApplied: boolean } {
  if (blockingFindings.length > 0) return { decision: "BLOCK", voteFloorApplied: false };

  const scoreDecision = decisionFromScore(score);
  if (scoreDecision === "DEPLOY" && hasCriticalVote(agents)) {
    return { decision: "REVIEW", voteFloorApplied: true };
  }
  return { decision: scoreDecision, voteFloorApplied: false };
}

// Single source of truth for "which agent(s) said this" — every place
// that names an agent in generated text (here, and implicitly the agent
// cards via NormalizedFinding.sourceAgents) reads from the same
// AGENTS config and the same finding.sourceAgents array, so the banner
// can never name a different agent than the one the finding actually
// came from.
function describeSourceAgents(sourceAgents: AgentRole[]): string {
  const names = sourceAgents.map((role) => AGENTS[role].name);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function buildOverrideWarnings(
  findings: NormalizedFinding[],
  blockingFindings: NormalizedFinding[],
  decision: Decision,
  score: number,
  voteFloorApplied: boolean
): string[] {
  const warnings: string[] = [];

  if (blockingFindings.length > 0) {
    const categories = blockingFindings.map((f) => f.category).join(", ");
    warnings.push(
      blockingFindings.length === 1
        ? `"${blockingFindings[0].category}" is a mandatory deployment gate — deployment is blocked regardless of the score or any individual agent's rating.`
        : `${blockingFindings.length} mandatory deployment gates were triggered (${categories}) — deployment is blocked regardless of the score or any individual agent's rating.`
    );
  }

  const criticalFindings = findings.filter((f) => f.severity === "critical");
  const nonBlockingCritical = criticalFindings.filter((f) => !blockingFindings.includes(f));

  if (nonBlockingCritical.length > 0) {
    // findings is already sorted severity-first, confidence-second by
    // mergeFindings, so [0] is the most significant one to call out.
    const top = nonBlockingCritical[0];
    const base = `${describeSourceAgents(top.sourceAgents)} identified a critical vulnerability ("${top.category}") — this heavily impacted the score.`;
    warnings.push(
      voteFloorApplied
        ? `${base} A validated CRITICAL vote floors the verdict at Review Required, regardless of the score.`
        : base
    );
  }

  if (criticalFindings.length >= 2) {
    warnings.push(`${criticalFindings.length} critical findings were identified across agents.`);
  }

  // Score-driven BLOCK with no mandatory gate and no critical finding at
  // all: an agent's vote reflects only its own findings, so it's entirely
  // possible for every agent to individually land on CAUTION while the
  // combined findings across all three still cross the BLOCK threshold —
  // e.g. five high-severity findings (-15 each) alone push the score
  // below 40. Without this, the two warnings above stay empty and the UI
  // falls back to language that assumes a critical finding exists, which
  // reads as a contradiction next to three CAUTION badges.
  if (decision === "BLOCK" && blockingFindings.length === 0 && criticalFindings.length === 0) {
    const highCount = findings.filter((f) => f.severity === "high").length;
    warnings.push(
      highCount > 0
        ? `No finding is a mandatory gate or rated critical, but ${highCount} high-severity finding${highCount === 1 ? "" : "s"} across agents pulled the score down to ${score}/100 — below the deployment threshold.`
        : `No finding is a mandatory gate or rated critical, but the combined findings across agents pulled the score down to ${score}/100 — below the deployment threshold.`
    );
  }

  return warnings;
}

function buildSummary(decision: Decision, findings: NormalizedFinding[], blockingFindings: NormalizedFinding[]): string {
  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const highCount = findings.filter((f) => f.severity === "high").length;

  if (findings.length === 0) {
    return "All agents reported a clean result. No issues found — ready for production.";
  }
  if (decision === "BLOCK" && blockingFindings.length > 0) {
    const categories = blockingFindings.map((f) => f.category).join(", ");
    return `Deployment blocked by mandatory security gate: ${categories}. Must be resolved regardless of the score.`;
  }
  if (decision === "DEPLOY") {
    return `${findings.length} minor finding${findings.length > 1 ? "s" : ""} noted, none blocking. Cleared for deployment.`;
  }
  if (decision === "REVIEW") {
    const detail = criticalCount > 0 ? `, including ${criticalCount} critical` : highCount > 0 ? `, including ${highCount} high-severity` : "";
    return `Review recommended. ${findings.length} unique finding${findings.length > 1 ? "s" : ""} identified${detail}.`;
  }
  // BLOCK: name whichever severity actually drove it — a score-driven
  // block (no mandatory gate) can happen purely from high-severity
  // volume with zero critical findings, so don't claim criticals exist
  // when they don't.
  if (criticalCount > 0) {
    return `Deployment blocked. ${criticalCount} critical finding${criticalCount === 1 ? "" : "s"} detected across agents.`;
  }
  if (highCount > 0) {
    return `Deployment blocked. ${highCount} high-severity finding${highCount === 1 ? "" : "s"} across agents pulled the score below the deployment threshold.`;
  }
  return `Deployment blocked. The combined findings across agents pulled the score below the deployment threshold.`;
}

function buildReasoning(agents: AgentResult[]): string {
  return agents
    .map((a) =>
      a.available ? `${a.name}: ${a.vote} — ${a.reasoning}` : `${a.name}: UNAVAILABLE — ${a.reasoning}`
    )
    .join("\n\n");
}

export function runConsensus(agents: AgentResult[]): ConsensusResult {
  const availableAgents = agents.filter((a) => a.available);
  const unavailableAgents = agents.filter((a) => !a.available).map((a) => a.role);
  const isPartialEvidence = availableAgents.length < 3;

  // The one normalized, deduplicated findings list everything else derives from.
  const uniqueFindings = mergeFindings(agents);

  const score = scoreFromFindings(uniqueFindings);
  const blockingFindings = findBlockingFindings(uniqueFindings);
  const { decision, voteFloorApplied } = decideVerdict(score, blockingFindings, agents);
  const overrideWarnings = buildOverrideWarnings(uniqueFindings, blockingFindings, decision, score, voteFloorApplied);
  const summary = buildSummary(decision, uniqueFindings, blockingFindings);
  const reasoning = buildReasoning(agents);

  // Computed from `agents` alone — deliberately independent of score,
  // decision, blockingFindings, and voteFloorApplied above. Nothing above
  // this line is read by panel agreement, and nothing below reads it back.
  const panelAgreement = derivePanelAgreement(agents);
  const panelAgreementReason = describePanelAgreement(panelAgreement, agents);

  const agentVotes: Record<AgentRole, AgentVote | "UNAVAILABLE"> = {
    "bug-hunter": "UNAVAILABLE",
    "security-sentinel": "UNAVAILABLE",
    "performance-architect": "UNAVAILABLE",
  };
  for (const agent of agents) {
    agentVotes[agent.role] = agent.available ? agent.vote : "UNAVAILABLE";
  }

  return {
    decision,
    score,
    summary,
    overrideWarnings,
    agentVotes,
    reasoning,
    isPartialEvidence,
    partialWarning: isPartialEvidence
      ? `${unavailableAgents.length} agent(s) unavailable. Decision made with incomplete evidence.`
      : undefined,
    unavailableAgents,
    uniqueFindings,
    blockingFindings,
    voteFloorApplied,
    panelAgreement,
    panelAgreementReason,
  };
}
