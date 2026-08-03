// lib/severity-colors.ts
// Single source of truth for the severity → dot-color mapping used
// across the UI. Previously duplicated independently in
// components/AgentCard.tsx (its own severityDot() function and the
// SeverityPills config) and lib/executive-summary-text.ts.

import { FindingSeverity } from "./agents";

export const SEVERITY_DOT_COLOR: Record<FindingSeverity, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-stone-400",
};
