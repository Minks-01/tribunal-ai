// lib/executive-summary-text.ts
// Pure, presentation-facing text/style derivation for the Executive
// Summary — no React, no side effects. Extracted from app/page.tsx so
// this logic can be tested the same way lib/consensus.ts's own text
// generation (buildSummary, buildOverrideWarnings) already is.

import { ConsensusResult, Decision } from "./consensus";

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

export function whyBlocked(consensus: ConsensusResult): string {
  if (consensus.overrideWarnings.length > 0) {
    return consensus.overrideWarnings[0];
  }
  if (consensus.uniqueFindings.length === 0) {
    return "All specialist agents reported a clean result — no issues were surfaced during review.";
  }
  if (consensus.decision === "DEPLOY") {
    return `${consensus.uniqueFindings.length} minor finding${consensus.uniqueFindings.length > 1 ? "s were" : " was"} noted, but none severe enough to block deployment.`;
  }
  return consensus.decision === "BLOCK"
    ? "The combined findings across agents did not meet the bar for deployment."
    : "At least one agent raised concerns that a reviewer should weigh in on before this code ships.";
}

export function nextStepFor(decision: Decision): string {
  switch (decision) {
    case "BLOCK":
      return "Fix the issues above, then generate a secure version and re-run the tribunal.";
    case "REVIEW":
      return "Get a teammate to review the findings above before deploying.";
    case "DEPLOY":
      return "No blocking issues. Clear to deploy.";
  }
}
