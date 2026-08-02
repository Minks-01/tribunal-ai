"use client";

import { AgentResult, Finding } from "@/lib/agents";
import {
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  Skull,
  WifiOff,
  ChevronDown,
} from "lucide-react";

function SeverityPills({ findings }: { findings: Finding[] }) {
  const counts: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) {
    if (counts[f.severity] !== undefined) counts[f.severity]++;
  }

  const config: Record<string, { label: string; dot: string; text: string; bg: string }> = {
    critical: { label: "Critical", dot: "bg-red-500", text: "text-red-700", bg: "bg-red-50" },
    high:     { label: "High",     dot: "bg-orange-500", text: "text-orange-700", bg: "bg-orange-50" },
    medium:   { label: "Medium",   dot: "bg-amber-400", text: "text-amber-700", bg: "bg-amber-50" },
    low:      { label: "Low",      dot: "bg-stone-400", text: "text-stone-600", bg: "bg-stone-100" },
  };

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {Object.entries(counts)
        .filter(([, count]) => count > 0)
        .map(([severity, count]) => {
          const c = config[severity];
          return (
            <span
              key={severity}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${c.bg} ${c.text}`}
            >
              <span className={`inline-block w-1.5 h-1.5 rounded-full ${c.dot}`} />
              {c.label} {count}
            </span>
          );
        })}
    </div>
  );
}

function VoteBadge({ vote, available }: { vote: string; available: boolean }) {
  if (!available) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 text-stone-600">
        <WifiOff size={11} />
        Unavailable
      </span>
    );
  }

  const config: Record<string, { bg: string; text: string; icon: React.ReactNode }> = {
    SAFE: {
      bg: "bg-green-50",
      text: "text-green-700",
      icon: <ShieldCheck size={11} />,
    },
    CAUTION: {
      bg: "bg-amber-50",
      text: "text-amber-700",
      icon: <ShieldAlert size={11} />,
    },
    CRITICAL: {
      bg: "bg-red-50",
      text: "text-red-700",
      icon: <Skull size={11} />,
    },
  };

  const c = config[vote] || config.SAFE;

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${c.bg} ${c.text}`}>
      {c.icon}
      {vote}
    </span>
  );
}

// Presentation-only ordering: findings within a card are shown worst-first
// (critical, then high, medium, low). This never touches severity itself —
// it only decides display order for the same validated findings array.
// Array.prototype.sort is stable (guaranteed by spec since ES2019), so
// findings that share a severity keep their original relative order.
const SEVERITY_DISPLAY_ORDER: Record<Finding["severity"], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function sortFindingsBySeverity(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) => SEVERITY_DISPLAY_ORDER[a.severity] - SEVERITY_DISPLAY_ORDER[b.severity]
  );
}

function severityDot(severity: string): string {
  if (severity === "critical") return "bg-red-500";
  if (severity === "high") return "bg-orange-500";
  if (severity === "medium") return "bg-amber-400";
  return "bg-stone-400";
}

export function verdictDot(vote: string, available: boolean): string {
  if (!available) return "bg-stone-400";
  if (vote === "CRITICAL") return "bg-red-500";
  if (vote === "CAUTION") return "bg-amber-400";
  return "bg-green-500";
}

function firstSentence(text: string): string {
  const idx = text.search(/[.!?](\s|$)/);
  if (idx === -1) return text.trim();
  return text.slice(0, idx + 1).trim();
}

function FindingDetail({ f }: { f: Finding }) {
  const severityLabels: Record<string, string> = {
    low: "Low",
    medium: "Medium",
    high: "High",
    critical: "Critical",
  };

  return (
    <div className="py-3.5">
      <div className="flex items-center gap-2 mb-1.5">
        <span className={`inline-block w-1.5 h-1.5 rounded-full ${severityDot(f.severity)}`} />
        <span className="text-[11px] font-semibold text-stone-700 uppercase tracking-wide">
          {severityLabels[f.severity] || f.severity}
        </span>
        <span className="text-[11px] text-stone-400" aria-hidden="true">·</span>
        <span className="text-[11px] text-stone-600">{f.category}</span>
      </div>
      <p className="text-[13.5px] text-stone-800 leading-[1.65] pl-3.5">
        {f.description}
      </p>
      <div className="flex items-center gap-1.5 pl-3.5 mt-1.5 text-[11px] text-stone-500">
        <span className="font-semibold uppercase tracking-wide text-stone-400">Evidence</span>
        <span aria-hidden="true">·</span>
        {f.line && (
          <>
            <span className="font-mono tabular-nums">Line {f.line}</span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span className="tabular-nums">{Math.round(f.confidence * 100)}% confidence</span>
      </div>
    </div>
  );
}

interface AgentCardProps {
  agent: AgentResult;
  isOpen: boolean;
  onToggle: () => void;
}

export default function AgentCard({ agent, isOpen, onToggle }: AgentCardProps) {
  const hasCorrections = (agent.auditEvents?.length ?? 0) > 0;
  const hasFindings = agent.available && agent.findings.length > 0;
  const sortedFindings = sortFindingsBySeverity(agent.findings);
  const summary = agent.available ? firstSentence(agent.reasoning) : agent.reasoning;
  const hasMoreReasoning = agent.available && agent.reasoning.trim().length > summary.length;
  const canExpand = hasFindings || hasCorrections || hasMoreReasoning;

  return (
    <div className="bg-white rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      {/* Header */}
      <div className="px-5 pt-4 pb-1 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-lg shrink-0" aria-hidden="true">{agent.icon}</span>
          <span className="text-[14px] font-semibold text-stone-900 truncate">{agent.name}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {agent.available && agent.originalVote && agent.originalVote !== agent.vote && (
            <span className="text-[10px] text-stone-500 line-through hidden sm:inline">
              {agent.originalVote}
            </span>
          )}
          <VoteBadge vote={agent.vote} available={agent.available} />
        </div>
      </div>

      {/* Short summary + key findings as bullets — the scannable layer */}
      <div className="px-5 pb-4 pt-2.5">
        <p className="text-[13.5px] text-stone-600 leading-relaxed mb-3">{summary}</p>

        {!agent.available ? (
          <div className="flex items-center gap-2 text-stone-600 text-[13px]">
            <WifiOff size={14} className="shrink-0" />
            <span>No response received from this agent.</span>
          </div>
        ) : agent.findings.length === 0 ? (
          <div className="flex items-center gap-2 text-green-700 text-[13.5px]">
            <ShieldCheck size={15} />
            <span className="font-medium">No issues found</span>
          </div>
        ) : (
          <>
            {agent.findings.length > 1 && (
              <div className="mb-2.5">
                <SeverityPills findings={agent.findings} />
              </div>
            )}
            <ul className="space-y-1.5">
              {sortedFindings.map((f, i) => (
                <li key={i} className="flex items-start gap-2 text-[13px] text-stone-800 leading-snug">
                  <span className={`mt-[6px] inline-block w-1.5 h-1.5 rounded-full shrink-0 ${severityDot(f.severity)}`} />
                  <span>
                    <span className="font-medium">{f.category}</span>
                    {f.line && <span className="text-stone-500"> · line {f.line}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        {hasCorrections && (
          <div className="flex items-start gap-2 mt-3">
            <AlertTriangle size={13} className="text-amber-600 mt-0.5 shrink-0" />
            <p className="text-[12px] text-amber-800 leading-relaxed">
              Vote corrected by validator — see details below.
            </p>
          </div>
        )}
      </div>

      {/* Collapsible detail */}
      {canExpand && (
        <>
          <button
            onClick={onToggle}
            aria-expanded={isOpen}
            className="w-full px-5 py-3 flex items-center justify-between gap-3 border-t border-stone-100 hover:bg-stone-50 active:bg-stone-100 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-stone-900"
          >
            <span className="text-[13px] font-semibold text-stone-700">
              {isOpen ? "Hide details" : "Show details"}
            </span>
            <ChevronDown
              size={16}
              className={`text-stone-500 transition-transform duration-200 shrink-0 ${isOpen ? "rotate-180" : ""}`}
            />
          </button>

          {isOpen && (
            <div className="animate-fade-in">
              <div className="px-5 pt-5 pb-4 bg-stone-50/70 border-t border-stone-100">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${verdictDot(agent.vote, agent.available)}`}
                    aria-hidden="true"
                  />
                  <span className="text-[14px] font-bold text-stone-900">
                    {agent.name} — {agent.available ? agent.vote : "UNAVAILABLE"}
                  </span>
                </div>
                {hasMoreReasoning && (
                  <p className="text-[13.5px] text-stone-700 leading-relaxed mt-3">{agent.reasoning}</p>
                )}
              </div>

              {hasCorrections && (
                <div className="px-5 py-4 bg-amber-50/60 border-t border-amber-100">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle size={14} className="text-amber-600 mt-0.5 shrink-0" />
                    <div className="space-y-1.5">
                      <p className="text-[12px] font-semibold text-amber-900">
                        Corrected by validator
                      </p>
                      {agent.auditEvents?.map((e, i) => (
                        <p key={i} className="text-[12px] text-amber-800 leading-relaxed">
                          <span className="font-mono text-[11px] text-amber-700">[{e.type}]</span>{" "}
                          {e.message}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {hasFindings && (
                <div className="px-5 divide-y divide-stone-100 border-t border-stone-100">
                  {sortedFindings.map((f, i) => (
                    <FindingDetail key={i} f={f} />
                  ))}
                </div>
              )}

              {agent.available && (
                <div className="px-5 py-3 bg-stone-50/50 flex justify-end border-t border-stone-100">
                  <span className="text-[11px] text-stone-500 font-mono tabular-nums">
                    Reviewed in {agent.timeMs}ms
                  </span>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
