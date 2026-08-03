"use client";

import { ConsensusResult } from "@/lib/consensus";
import { truncate, whyBlocked, nextStepFor } from "@/lib/executive-summary-text";
import { SEVERITY_DOT_COLOR } from "@/lib/severity-colors";
import { FileText, Info } from "lucide-react";

export default function ExecutiveSummary({
  consensus,
  onViewDetails,
}: {
  consensus: ConsensusResult;
  onViewDetails: () => void;
}) {
  // Same normalized, deduplicated findings the score and verdict were
  // computed from — never a separately-aggregated (and possibly
  // inconsistent) list.
  const findings = consensus.uniqueFindings.slice(0, 3);

  return (
    <div className="bg-white rounded-xl p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] h-full">
      <div className="flex items-center gap-2.5 mb-4">
        <FileText size={15} className="text-stone-600" strokeWidth={2} />
        <h2 className="text-[12px] font-semibold text-stone-600 uppercase tracking-[0.1em]">
          Executive Summary
        </h2>
      </div>

      <div className="space-y-4">
        <p className="text-[15.5px] text-stone-800 leading-[1.7]">{whyBlocked(consensus)}</p>
        {consensus.isPartialEvidence && consensus.partialWarning && (
          <p className="text-[13.5px] text-amber-800 leading-relaxed -mt-2.5">{consensus.partialWarning}</p>
        )}

        {findings.length > 0 && (
          <div>
            <h3 className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide mb-2">
              Top {findings.length} issue{findings.length > 1 ? "s" : ""}
            </h3>
            <ul className="space-y-2.5">
              {findings.map((f, i) => (
                <li key={i} className="flex items-start gap-2 text-[14.5px] text-stone-700 leading-[1.55]">
                  <span className={`mt-[8px] inline-block w-1.5 h-1.5 rounded-full shrink-0 ${SEVERITY_DOT_COLOR[f.severity]}`} />
                  <span>
                    <span className="font-semibold text-stone-900">{f.category}</span>
                    {" — "}
                    {truncate(f.description, 80)}
                  </span>
                </li>
              ))}
            </ul>
            <div
              role="note"
              className="flex items-start gap-2.5 bg-stone-50 border border-stone-200 rounded-lg px-3.5 py-3 mt-3"
            >
              <Info size={15} className="text-stone-500 mt-[1px] shrink-0" aria-hidden="true" />
              <p className="text-[13px] text-stone-600 leading-relaxed">
                Showing the top 3 findings. View{" "}
                <button
                  onClick={(e) => {
                    // Blur first: leaving the button focused fights the
                    // smooth scroll below — the browser's own "keep the
                    // focused element in view" behavior wins the race
                    // against a scrollIntoView animation targeting
                    // somewhere else, and the page never actually reaches
                    // Detailed Reports.
                    e.currentTarget.blur();
                    onViewDetails();
                  }}
                  className="font-semibold text-stone-800 hover:text-stone-900 underline decoration-stone-400 underline-offset-2 hover:decoration-stone-600 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-stone-900"
                >
                  Detailed Reports
                </button>{" "}
                for the complete analysis and evidence.
              </p>
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-stone-100">
          <h3 className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide mb-1.5">
            Recommendation
          </h3>
          <p className="text-[15px] text-stone-800 leading-[1.65]">{nextStepFor(consensus.decision)}</p>
        </div>
      </div>
    </div>
  );
}
