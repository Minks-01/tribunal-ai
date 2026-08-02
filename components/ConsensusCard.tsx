"use client";

import { ConsensusResult } from "@/lib/consensus";
import { AgentResult } from "@/lib/agents";
import { SCORE_BAR_THRESHOLDS } from "@/lib/score-thresholds";
import { verdictDot } from "./AgentCard";
import {
  CheckCircle,
  AlertOctagon,
  XOctagon,
  WifiOff,
  ChevronDown,
  Users,
} from "lucide-react";
import { useState } from "react";

interface Props {
  consensus: ConsensusResult;
  agents: AgentResult[];
}

export default function ConsensusCard({ consensus, agents }: Props) {
  const [showReasoning, setShowReasoning] = useState(false);

  const decisionConfig = {
    DEPLOY: {
      icon: <CheckCircle size={22} strokeWidth={2} />,
      label: "Deploy",
      badgeText: "text-green-700",
      accent: "bg-green-500",
      scoreColor: "text-green-600",
    },
    REVIEW: {
      icon: <AlertOctagon size={22} strokeWidth={2} />,
      label: "Review Required",
      badgeText: "text-amber-700",
      accent: "bg-amber-500",
      scoreColor: "text-amber-600",
    },
    BLOCK: {
      icon: <XOctagon size={22} strokeWidth={2} />,
      label: "Blocked",
      badgeText: "text-red-700",
      accent: "bg-red-500",
      scoreColor: "text-red-600",
    },
  };

  const cfg = decisionConfig[consensus.decision];

  // Panel Agreement is a transparency signal, not a risk signal — it
  // deliberately uses a neutral color family distinct from the red/amber/
  // green severity palette used for the decision and vote grid above, so it
  // never reads as "another severity indicator."
  const panelAgreementLabel: Record<typeof consensus.panelAgreement, string> = {
    UNANIMOUS: "Unanimous",
    MAJORITY: "Majority",
    SPLIT: "Split",
    LIMITED_EVIDENCE: "Limited Evidence",
  };

  const scoreBarColor =
    consensus.score >= SCORE_BAR_THRESHOLDS.GREEN ? "bg-green-500" :
    consensus.score >= SCORE_BAR_THRESHOLDS.AMBER ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="bg-white rounded-xl overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
      {/* Accent bar */}
      <div className={`h-1 ${cfg.accent}`} />

      <div className="p-6 md:p-7">
        {/* Score + decision header — the score is the first thing the eye should hit */}
        <div className="flex items-center gap-5 mb-5">
          <div className="shrink-0 w-[86px] leading-none text-center">
            <div className={`text-[46px] font-bold tabular-nums tracking-tight ${cfg.scoreColor}`}>
              {consensus.score}
            </div>
            <div className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide mt-1">
              out of 100
            </div>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1.5">
              <span className={cfg.badgeText}>{cfg.icon}</span>
              <h2 className="text-[22px] font-bold text-stone-900 tracking-tight">
                {cfg.label}
              </h2>
            </div>
            <p className="text-[15px] text-stone-600 leading-[1.6]">
              {consensus.summary}
            </p>
          </div>
        </div>

        {/* Panel Agreement — a transparency signal about how the three
            independent specialists' votes agreed, not a risk signal. Kept
            visually distinct from the decision/vote-grid severity colors.
            Hidden when evidence is partial: "cannot be assessed" has
            nothing to add once the partial-evidence banner below has
            already said the decision itself ran on incomplete input —
            showing both would be two boxes making the same point. The
            partial-evidence banner is the single source of truth for that
            condition; Panel Agreement defers to it rather than restating it. */}
        {!consensus.isPartialEvidence && (
          <div className="flex items-start gap-2.5 mb-5 p-3.5 rounded-lg bg-indigo-50">
            <Users size={14} className="text-indigo-600 mt-0.5 shrink-0" />
            <div>
              <span className="text-[13px] font-semibold text-indigo-800">
                Panel Agreement: {panelAgreementLabel[consensus.panelAgreement]}
              </span>
              <p className="text-[13px] text-indigo-700 leading-relaxed mt-0.5">
                {consensus.panelAgreementReason}
              </p>
            </div>
          </div>
        )}

        {/* Score bar */}
        <div className="mb-7">
          <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ease-out ${scoreBarColor}`}
              style={{ width: `${consensus.score}%` }}
            />
          </div>
        </div>

        {/* Partial evidence warning */}
        {consensus.isPartialEvidence && (
          <div className="mb-5 p-3.5 rounded-lg bg-amber-50">
            <div className="flex items-start gap-2.5">
              <AlertOctagon size={14} className="text-amber-600 mt-0.5 shrink-0" />
              <p className="text-[13px] text-amber-800 leading-relaxed">
                {consensus.partialWarning}
              </p>
            </div>
          </div>
        )}

        {/* Override warnings */}
        {consensus.overrideWarnings.length > 0 && (
          <div className="space-y-2 mb-5">
            {consensus.overrideWarnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50">
                <AlertOctagon size={14} className="text-red-600 mt-0.5 shrink-0" />
                <p className="text-[13px] text-red-800 leading-relaxed">{w}</p>
              </div>
            ))}
          </div>
        )}

        {/* Vote grid */}
        <div className="grid grid-cols-3 gap-3">
          {Object.entries(consensus.agentVotes).map(([role, vote]) => {
            const isUnavailable = vote === "UNAVAILABLE";
            const roleLabel = role.replace("-", " ");

            const voteConfig: Record<string, { text: string; bg: string }> = {
              SAFE: { text: "text-green-700", bg: "bg-green-50" },
              CAUTION: { text: "text-amber-700", bg: "bg-amber-50" },
              CRITICAL: { text: "text-red-700", bg: "bg-red-50" },
              UNAVAILABLE: { text: "text-stone-600", bg: "bg-stone-100" },
            };

            const vc = voteConfig[vote] || voteConfig.UNAVAILABLE;

            return (
              <div key={role} className={`rounded-lg p-3 text-center ${vc.bg}`}>
                <div className="text-[11px] font-semibold text-stone-600 uppercase tracking-[0.08em] mb-1.5">
                  {roleLabel}
                </div>
                {isUnavailable ? (
                  <div className="flex items-center justify-center gap-1 text-[13px] font-semibold text-stone-600">
                    <WifiOff size={12} />
                    Unavailable
                  </div>
                ) : (
                  <div className={`text-[14px] font-semibold ${vc.text}`}>{vote}</div>
                )}
              </div>
            );
          })}
        </div>

        {/* Reasoning toggle */}
        <div className="mt-6 pt-5 border-t border-stone-100">
          <button
            onClick={() => setShowReasoning(!showReasoning)}
            aria-expanded={showReasoning}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-stone-700 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200 transition-colors rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 px-2.5 py-1.5 -ml-2.5"
          >
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 ${showReasoning ? "rotate-180" : ""}`}
            />
            {showReasoning ? "Hide reasoning" : "Show reasoning"}
          </button>
          {showReasoning && (
            <div className="mt-4 bg-stone-50 rounded-lg p-5">
              {agents.map((a, i) => (
                <div key={a.role} className={i > 0 ? "mt-4 pt-4 border-t border-stone-200" : ""}>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block w-2 h-2 rounded-full shrink-0 ${verdictDot(a.vote, a.available)}`}
                      aria-hidden="true"
                    />
                    <span className="text-[14px] font-bold text-stone-900">
                      {a.name} — {a.available ? a.vote : "UNAVAILABLE"}
                    </span>
                  </div>
                  <p className="text-[13px] text-stone-700 leading-relaxed mt-2 whitespace-pre-wrap">
                    {a.reasoning}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
