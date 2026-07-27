"use client";

import { useState, useRef, useEffect } from "react";
import CodeInput from "@/components/CodeInput";
import AgentCard from "@/components/AgentCard";
import ConsensusCard from "@/components/ConsensusCard";
import FixWorkflow, { GenerateStatus } from "@/components/FixWorkflow";
import DiffPreview from "@/components/DiffPreview";
import { AgentResult, AgentRole, FindingSeverity } from "@/lib/agents";
import { ConsensusResult, Decision } from "@/lib/consensus";
import { AlertCircle, HelpCircle, ChevronDown, FileText, GitCompare, RotateCcw, Info } from "lucide-react";

function HowItWorks() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-[13px] font-semibold text-stone-700 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200 transition-colors rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 px-2.5 py-1.5 -ml-2.5"
      >
        <HelpCircle size={15} />
        How it works
        <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-3 p-5 bg-white rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.04)] animate-fade-in">
          <ol className="space-y-3 text-[14px] text-stone-700 leading-relaxed">
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">1.</span>
              <span>Paste your code into the editor.</span>
            </li>
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">2.</span>
              <span>Three specialist agents independently review for bugs, security, and performance.</span>
            </li>
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">3.</span>
              <span>A deterministic consensus engine validates the evidence and decides: Deploy, Review, or Block.</span>
            </li>
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">4.</span>
              <span>Review the Executive Summary and detailed reports, then walk through the Fix Workflow or re-run.</span>
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}

const SEVERITY_DOT: Record<FindingSeverity, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-stone-400",
};

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

function whyBlocked(consensus: ConsensusResult): string {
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

function nextStepFor(decision: Decision): string {
  switch (decision) {
    case "BLOCK":
      return "Fix the issues above, then generate a secure version and re-run the tribunal.";
    case "REVIEW":
      return "Get a teammate to review the findings above before deploying.";
    case "DEPLOY":
      return "No blocking issues. Clear to deploy.";
  }
}

function ExecutiveSummary({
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
                  <span className={`mt-[8px] inline-block w-1.5 h-1.5 rounded-full shrink-0 ${SEVERITY_DOT[f.severity]}`} />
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

export default function Home() {
  const [agents, setAgents] = useState<AgentResult[] | null>(null);
  const [consensus, setConsensus] = useState<ConsensusResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openRoles, setOpenRoles] = useState<Set<AgentRole>>(new Set());
  const [fixStatus, setFixStatus] = useState<GenerateStatus>("idle");
  const [submittedCode, setSubmittedCode] = useState("");
  const [secureCode, setSecureCode] = useState<string | null>(null);
  const [secureSummary, setSecureSummary] = useState("");
  // Seeds the code editor when a re-run should start from generated code
  // rather than a blank paste. `codeInputKey` forces CodeInput to remount
  // (and re-read `presetCode` as its initial value) each time this happens.
  const [presetCode, setPresetCode] = useState("");
  const [presetAutoFocus, setPresetAutoFocus] = useState(false);
  const [codeInputKey, setCodeInputKey] = useState(0);
  const inputRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const secureVersionRef = useRef<HTMLDivElement>(null);
  const detailedReportsRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to the start of the results once a new analysis lands.
  useEffect(() => {
    if (agents && consensus) {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [agents, consensus]);

  // Auto-scroll to the generated secure version as soon as it's ready, so
  // "Generate Secure Version" always lands the user somewhere new instead
  // of leaving them looking at the button they just clicked.
  useEffect(() => {
    if (fixStatus === "success") {
      secureVersionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [fixStatus]);

  // Auto-scroll the moment a new analysis actually starts (not when it's
  // merely requested) — this is the single owner of "make the loading
  // state visible" for every entry point (manual submit, re-run, re-run
  // with a freshly-seeded long file). Aligning the input section's
  // *bottom* edge to the viewport keeps the "Analysing…" button in view
  // regardless of how tall the pasted/generated code is, and firing from
  // an effect (rather than synchronously inside the click handler) means
  // it always measures the DOM after CodeInput has already remounted
  // with the new content, not the stale layout from before the click.
  useEffect(() => {
    if (loading) {
      inputRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [loading]);

  async function handleSubmit(code: string) {
    setLoading(true);
    setError(null);
    setAgents(null);
    setConsensus(null);
    setOpenRoles(new Set());
    setFixStatus("idle");
    setSecureCode(null);
    setSecureSummary("");
    setSubmittedCode(code);

    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");

      setAgents(data.agents);
      setConsensus(data.consensus);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Re-run using a specific code string (the generated secure version) as
  // the new analysis input — seeds the editor and starts the analysis
  // immediately. handleSubmit already resets every piece of prior-run
  // state, so there's nothing else to clear here. The scroll itself is
  // owned by the `loading` effect above, not done here — that avoids a
  // scroll firing against the stale (pre-remount) layout and a second,
  // competing scroll once the DOM catches up.
  function reRunWithCode(code: string) {
    setPresetCode(code);
    setPresetAutoFocus(false);
    setCodeInputKey((k) => k + 1);
    handleSubmit(code);
  }

  function handleReRun() {
    if (secureCode) {
      reRunWithCode(secureCode);
      return;
    }
    setAgents(null);
    setConsensus(null);
    setError(null);
    setOpenRoles(new Set());
    setFixStatus("idle");
    inputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // A true "start over" — every piece of run state is wiped, the editor
  // itself is cleared (not just the results beneath it), and focus lands
  // back in it so the user can paste immediately. This is the DEPLOY
  // panel's "Run another analysis" action; unlike handleReRun it never
  // preserves the previous code, since there's nothing left to iterate on.
  function handleStartOver() {
    setAgents(null);
    setConsensus(null);
    setError(null);
    setOpenRoles(new Set());
    setFixStatus("idle");
    setSecureCode(null);
    setSecureSummary("");
    setSubmittedCode("");
    setPresetCode("");
    setPresetAutoFocus(true);
    setCodeInputKey((k) => k + 1);
    inputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleViewDraft() {
    secureVersionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleViewDetailedReports() {
    detailedReportsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleClear() {
    setAgents(null);
    setConsensus(null);
    setError(null);
  }

  function handleToggleAgent(role: AgentRole) {
    setOpenRoles((prev) => {
      const next = new Set(prev);
      if (next.has(role)) next.delete(role);
      else next.add(role);
      return next;
    });
  }

  async function handleGenerateFix() {
    if (!agents) return;
    setFixStatus("generating");
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: submittedCode, agents }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Generation failed");

      setSecureCode(data.secureCode);
      setSecureSummary(data.summary || "");
      setFixStatus("success");
    } catch {
      setFixStatus("error");
    }
  }

  const hasResults = agents && consensus;
  const allAgentsOpen = !!agents && agents.length > 0 && agents.every((a) => openRoles.has(a.role));

  return (
    <main className="min-h-screen">
      <div className="max-w-[800px] mx-auto px-6 md:px-8 py-12 md:py-16">
        {/* Header */}
        <header className="flex items-start justify-between mb-[4.5rem]">
          <div>
            <h1 className="text-[38px] md:text-[46px] font-bold tracking-[-0.035em] text-stone-900 leading-[1.06] mb-4">
              Tribunal
            </h1>
            <p className="text-[16px] text-stone-600 leading-[1.6] max-w-[440px]">
              Three <span className="text-stone-900 font-medium">specialist agents</span> independently review your code. A{" "}
              <span className="text-stone-900 font-medium">consensus engine</span> decides whether to{" "}
              <span className="text-stone-900 font-medium">deploy</span>,{" "}
              <span className="text-stone-900 font-medium">review</span>, or{" "}
              <span className="text-stone-900 font-medium">block</span>.
            </p>
          </div>
          <div className="hidden sm:block pt-3">
            <HowItWorks />
          </div>
        </header>

        {/* Mobile How it works */}
        <div className="sm:hidden mb-8">
          <HowItWorks />
        </div>

        {/* Input */}
        <section ref={inputRef} className="mb-14 scroll-mt-8">
          <CodeInput
            key={codeInputKey}
            initialCode={presetCode}
            autoFocus={presetAutoFocus}
            onSubmit={handleSubmit}
            loading={loading}
            onClear={handleClear}
          />
        </section>

        {/* Error */}
        {error && (
          <div className="mb-8 flex items-start gap-3 py-4 animate-fade-in">
            <AlertCircle size={16} className="text-red-600 mt-0.5 shrink-0" />
            <p className="text-[14px] text-red-800 leading-relaxed">{error}</p>
          </div>
        )}

        {/* Results */}
        {hasResults && (
          <section ref={resultsRef} className="animate-slide-up space-y-10 scroll-mt-8">
            {/* 1. Tribunal Decision */}
            <div>
              <ConsensusCard consensus={consensus} agents={agents} />
            </div>

            {/* 2. Executive Summary + Fix Workflow */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6 items-start">
              <ExecutiveSummary consensus={consensus} onViewDetails={handleViewDetailedReports} />
              <FixWorkflow
                decision={consensus.decision}
                status={fixStatus}
                onGenerate={handleGenerateFix}
                onReRun={handleReRun}
                onViewDraft={handleViewDraft}
                onStartOver={handleStartOver}
              />
            </div>

            {/* Secure Version — only surfaces once a draft has been generated */}
            {fixStatus === "success" && secureCode !== null && (
              <div ref={secureVersionRef} id="secure-version" className="animate-fade-in scroll-mt-8">
                <div className="flex items-center gap-3 mb-4">
                  <GitCompare size={15} className="text-stone-600" strokeWidth={2} />
                  <h2 className="text-[12px] font-semibold text-stone-600 uppercase tracking-[0.1em]">
                    Secure Version
                  </h2>
                  <span className="text-[12px] text-stone-500">Draft ready for review</span>
                </div>
                <DiffPreview originalCode={submittedCode} secureCode={secureCode} summary={secureSummary} />

                <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  <button
                    onClick={() => reRunWithCode(secureCode)}
                    className="flex items-center justify-center gap-2 px-5 h-11 rounded-lg text-[14px] font-semibold bg-stone-900 text-white hover:bg-stone-800 active:scale-[0.98] transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900"
                  >
                    <RotateCcw size={15} />
                    Re-run Tribunal
                  </button>
                  <p className="text-[13px] text-stone-500 leading-relaxed">
                    Analyses the secure version above — no copy-paste needed.
                  </p>
                </div>
              </div>
            )}

            {/* 3. Detailed Reports */}
            <div ref={detailedReportsRef} className="scroll-mt-8">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-[12px] font-semibold text-stone-600 uppercase tracking-[0.1em]">
                    Detailed Reports
                  </h2>
                  <span className="text-[12px] text-stone-500">
                    {agents.filter((a) => a.available).length} of {agents.length} agents
                  </span>
                </div>
                <button
                  onClick={() =>
                    setOpenRoles(allAgentsOpen ? new Set() : new Set(agents.map((a) => a.role)))
                  }
                  aria-pressed={allAgentsOpen}
                  className="text-[13px] font-semibold text-stone-700 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200 transition-colors rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 px-2.5 py-1.5 -mr-2.5"
                >
                  {allAgentsOpen ? "Collapse all" : "Expand all"}
                </button>
              </div>
              <div className="space-y-3">
                {agents.map((agent) => (
                  <AgentCard
                    key={agent.role}
                    agent={agent}
                    isOpen={openRoles.has(agent.role)}
                    onToggle={() => handleToggleAgent(agent.role)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Footer */}
        <footer className="mt-16 text-center">
          <p className="text-[12px] text-stone-600 tracking-wide">
            Independent analysis. Evidence-based. Deterministic decision.
          </p>
        </footer>
      </div>
    </main>
  );
}
