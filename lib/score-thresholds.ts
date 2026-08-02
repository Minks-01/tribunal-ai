// lib/score-thresholds.ts
// Single source of truth for every score-based threshold in the app.
//
// These are deliberately two separate sets of numbers, not one shared
// value — DECISION_THRESHOLDS drive the actual deployment verdict
// (lib/consensus.ts), while SCORE_BAR_THRESHOLDS only decide how the
// score bar is colored in the UI (components/ConsensusCard.tsx). They
// have always been independent signals answering different questions
// ("is this safe to deploy" vs. "how should this look at a glance") and
// this file does not merge them. What it does is give both a single,
// visible home instead of being silently hardcoded in two unrelated
// files with no way to notice one exists next to the other.

export const DECISION_THRESHOLDS = {
  DEPLOY: 70,
  REVIEW: 40,
} as const;

export const SCORE_BAR_THRESHOLDS = {
  GREEN: 80,
  AMBER: 50,
} as const;
