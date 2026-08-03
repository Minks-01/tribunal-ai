// lib/tribunal-api-client.ts
// Thin client wrappers around the two API routes the frontend calls.
// Each function owns exactly the fetch call, request payload, response
// parsing, and error-shape handling that previously lived inline in
// app/page.tsx — unchanged, just relocated so it's callable (and
// eventually testable) independent of the page component.

import { AgentResult } from "./agents";
import { ConsensusResult } from "./consensus";

export interface ReviewResult {
  agents: AgentResult[];
  consensus: ConsensusResult;
}

export async function reviewCode(code: string): Promise<ReviewResult> {
  const res = await fetch("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");

  return { agents: data.agents, consensus: data.consensus };
}

export interface GenerateResult {
  secureCode: string;
  summary: string;
}

export async function requestSecureVersion(
  code: string,
  agents: AgentResult[]
): Promise<GenerateResult> {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, agents }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Generation failed");

  return { secureCode: data.secureCode, summary: data.summary || "" };
}
