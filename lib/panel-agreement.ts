// lib/panel-agreement.ts
// Panel Agreement: a transparency signal describing how the three
// independent specialist agents' validated votes agreed with each other.
//
// It answers exactly one question — how many distinct opinions did the
// panel reach — and nothing else. It deliberately does NOT measure how far
// apart those opinions are (that would smuggle in a notion of severity,
// which already belongs to the score/verdict/vote-grid, not here).
//
// Derived only from agent.vote and agent.available. It never reads
// findings, severity, score, or the deployment decision, and nothing in
// lib/consensus.ts's scoring or verdict logic reads it back — this module
// has no callers upstream of the UI. That one-way dependency is what makes
// "completely independent from the decision" an enforceable fact rather
// than a design intention.

import { AgentResult, AgentVote } from "./agents";

export type PanelAgreement = "UNANIMOUS" | "MAJORITY" | "SPLIT" | "LIMITED_EVIDENCE";

export function derivePanelAgreement(agents: AgentResult[]): PanelAgreement {
  const available = agents.filter((a) => a.available);

  // Quorum incompleteness is checked first and overrides everything below —
  // agreement isn't a meaningful measurement from fewer than all three
  // independent opinions, no matter what the available ones happen to say.
  if (available.length < 3) return "LIMITED_EVIDENCE";

  const distinctVotes = new Set(available.map((a) => a.vote));

  if (distinctVotes.size === 1) return "UNANIMOUS";
  if (distinctVotes.size === 2) return "MAJORITY";
  return "SPLIT"; // only possible when all three votes are pairwise distinct
}

// Generated from structured facts only — no AI-authored text. States who
// voted what in plain terms; never characterizes how severe the
// disagreement is, since that judgment is exactly what this module exists
// to leave to the score, the verdict, and the vote grid.
export function describePanelAgreement(agreement: PanelAgreement, agents: AgentResult[]): string {
  const available = agents.filter((a) => a.available);

  if (agreement === "LIMITED_EVIDENCE") {
    return `Only ${available.length} of ${agents.length} agents completed — panel agreement cannot be assessed.`;
  }

  if (agreement === "UNANIMOUS") {
    return `All three specialists reached the same vote (${available[0].vote}).`;
  }

  if (agreement === "SPLIT") {
    const parts = available.map((a) => `${a.name}: ${a.vote}`).join(", ");
    return `All three specialists reached different conclusions (${parts}).`;
  }

  // MAJORITY — exactly three available agents split into a 2-group and a
  // 1-group; name the majority's shared vote and the dissenter plainly.
  const groups = new Map<AgentVote, AgentResult[]>();
  for (const a of available) {
    const group = groups.get(a.vote) ?? [];
    group.push(a);
    groups.set(a.vote, group);
  }
  const [[majorityVote, majorityAgents], [, minorityAgents]] = [...groups.entries()].sort(
    (a, b) => b[1].length - a[1].length
  );

  const majorityNames = majorityAgents.map((a) => a.name).join(" and ");
  const minorityDesc = minorityAgents.map((a) => `${a.name} (${a.vote})`).join(", ");

  return `${majorityNames} agreed (${majorityVote}); ${minorityDesc} did not.`;
}
