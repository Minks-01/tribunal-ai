"use client";

import { Check, Sparkles, Loader2, AlertCircle, ArrowDown, RotateCcw, ShieldCheck } from "lucide-react";
import { Decision } from "@/lib/consensus";

export type GenerateStatus = "idle" | "generating" | "success" | "error";

// The primary CTA's wording follows the verdict that produced it: a BLOCK
// result names the fix directly, a REVIEW result keeps the neutral phrasing
// since nothing is mandatory yet.
const PRIMARY_CTA_LABEL: Record<Decision, string> = {
  BLOCK: "Fix Critical Issues",
  REVIEW: "Generate Secure Version",
  DEPLOY: "Generate Secure Version",
};

type StepTone = "done" | "active" | "error" | "todo";

function StepMarker({ children, tone }: { children: React.ReactNode; tone: StepTone }) {
  const toneClasses: Record<StepTone, string> = {
    done: "bg-green-600 text-white",
    active: "bg-stone-900 text-white",
    error: "bg-red-600 text-white",
    todo: "bg-stone-200 text-stone-600",
  };

  return (
    <span
      className={`absolute left-0 top-0 flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-semibold shrink-0 ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}

function Connector() {
  return <span className="absolute left-[9px] top-5 bottom-0 w-px bg-stone-200" />;
}

interface Props {
  decision: Decision;
  status: GenerateStatus;
  onGenerate: () => void;
  onReRun: () => void;
  onViewDraft: () => void;
  onStartOver: () => void;
}

export default function FixWorkflow({ decision, status, onGenerate, onReRun, onViewDraft, onStartOver }: Props) {
  const hasSecureDraft = status === "success";

  // Nothing to fix — the Fix Workflow (and everything in it) only makes
  // sense when there's a finding to act on. A clean deploy gets a compact
  // confirmation instead, with "run another analysis" as its only action.
  if (decision === "DEPLOY") {
    return (
      <div className="bg-white rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <h3 className="text-[13.5px] font-semibold text-stone-900 mb-1">Deployment Ready</h3>
        <p className="text-[12.5px] text-stone-500 leading-[1.5] mb-5">
          No blocking issues were found — this code is clear to ship.
        </p>

        <ul className="space-y-3 mb-5">
          <li className="flex items-center gap-2 text-[13px] font-semibold text-stone-800">
            <Check size={14} className="text-green-600 shrink-0" strokeWidth={3} />
            Analysis Complete
          </li>
          <li className="flex items-center gap-2 text-[13px] font-semibold text-stone-800">
            <ShieldCheck size={14} className="text-green-600 shrink-0" strokeWidth={2.5} />
            Ready for Deployment
          </li>
        </ul>

        <button
          onClick={onStartOver}
          className="w-full flex items-center justify-center gap-2 px-3 h-9 rounded-lg text-[13px] font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 active:bg-stone-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900"
        >
          <RotateCcw size={13} />
          Run another analysis
        </button>

        <div className="mt-4 pt-4 border-t border-stone-100 flex items-center gap-1.5 text-[11.5px] text-stone-500">
          <Sparkles size={11} className="shrink-0" />
          Powered by AI — always review before deploying
        </div>
      </div>
    );
  }

  const primaryLabel = PRIMARY_CTA_LABEL[decision];

  return (
    <div className="bg-white rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <h3 className="text-[13.5px] font-semibold text-stone-900 mb-1">Fix Workflow</h3>
      <p className="text-[12.5px] text-stone-500 leading-[1.5] mb-5">
        Review the findings, generate a secure version, then validate the fix.
      </p>

      <ol>
        {/* Step 1 — Analyse Complete */}
        <li className="relative pb-4 pl-7">
          <StepMarker tone="done">
            <Check size={11} strokeWidth={3} />
          </StepMarker>
          <Connector />
          <p className="text-[13px] font-semibold text-stone-800 leading-[1.4]">Analyse Complete</p>
        </li>

        {/* Step 2 — Generate Secure Version */}
        <li className="relative pb-4 pl-7">
          <StepMarker tone={status === "success" ? "done" : status === "error" ? "error" : "active"}>
            {status === "success" ? (
              <Check size={11} strokeWidth={3} />
            ) : status === "generating" ? (
              <Loader2 size={10} className="animate-spin" />
            ) : status === "error" ? (
              <AlertCircle size={11} />
            ) : (
              "2"
            )}
          </StepMarker>
          <Connector />
          <p className="text-[13px] font-semibold text-stone-800 leading-[1.4] mb-2">
            {primaryLabel}
          </p>

          {status !== "success" && (
            <button
              onClick={onGenerate}
              disabled={status === "generating"}
              aria-busy={status === "generating"}
              className={`
                w-full flex items-center justify-center gap-2 px-3 h-9 rounded-lg text-[13px] font-semibold
                transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900
                ${status === "generating"
                  ? "bg-stone-100 text-stone-500 cursor-not-allowed"
                  : "bg-stone-900 text-white hover:bg-stone-800 active:scale-[0.98]"
                }
              `}
            >
              {status === "generating" ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  Generating…
                </>
              ) : status === "error" ? (
                <>
                  <Sparkles size={13} />
                  Try again
                </>
              ) : (
                <>
                  <Sparkles size={13} />
                  {primaryLabel}
                </>
              )}
            </button>
          )}

          {status === "error" && (
            <p className="mt-2 text-[12px] text-red-700 leading-relaxed">
              Generation service unavailable. Try again shortly.
            </p>
          )}

          {status === "success" && (
            <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-green-700">
              <Check size={12} />
              Secure draft available
            </p>
          )}
        </li>

        {/* Step 3 — Review Changes (Diff) */}
        <li className="relative pb-4 pl-7">
          <StepMarker tone={status === "success" ? "active" : "todo"}>3</StepMarker>
          <Connector />
          <p
            className={`text-[13px] font-semibold leading-[1.4] ${
              status === "success" ? "text-stone-800" : "text-stone-500"
            }`}
          >
            Review Changes (Diff)
          </p>

          {status === "success" ? (
            <button
              onClick={onViewDraft}
              className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-stone-700 hover:text-stone-900 underline decoration-stone-300 underline-offset-2 hover:decoration-stone-500 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900"
            >
              View Secure Draft
              <ArrowDown size={12} />
            </button>
          ) : (
            <p className="text-[12px] text-stone-500 mt-0.5">Unlocks once a draft is generated.</p>
          )}
        </li>

        {/* Step 4 — Re-run Tribunal */}
        <li className="relative pl-7">
          <StepMarker tone={hasSecureDraft ? "active" : "todo"}>4</StepMarker>
          <p className="text-[13px] font-semibold text-stone-800 leading-[1.4] mb-2">Re-run Tribunal</p>
          <button
            onClick={onReRun}
            className={`w-full flex items-center justify-center gap-2 px-3 h-9 rounded-lg text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 ${
              hasSecureDraft
                ? "bg-stone-900 text-white hover:bg-stone-800 active:scale-[0.98]"
                : "text-stone-700 bg-stone-100 hover:bg-stone-200 active:bg-stone-300"
            }`}
          >
            <RotateCcw size={13} />
            Re-run Tribunal
          </button>
          <p className="text-[12px] text-stone-500 mt-1.5 leading-relaxed">
            {hasSecureDraft
              ? "Analyses the secure version above — no copy-paste needed."
              : "Starts a fresh analysis with the code you paste below."}
          </p>
        </li>
      </ol>

      <div className="mt-4 pt-4 border-t border-stone-100 flex items-center gap-1.5 text-[11.5px] text-stone-500">
        <Sparkles size={11} className="shrink-0" />
        Powered by AI — always review before deploying
      </div>
    </div>
  );
}
