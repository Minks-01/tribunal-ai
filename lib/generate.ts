// lib/generate.ts
// Secure-version generation: takes the original source code plus the
// Tribunal's findings and asks a model to produce a corrected version.
//
// Deliberately isolated from lib/claude.ts and the review/consensus
// pipeline — this module owns its own model client and prompt, so the
// generation provider can be swapped (or pointed at a different model)
// without touching the agent review flow.

import Anthropic from "@anthropic-ai/sdk";
import { AgentResult } from "./agents";
import { mergeFindings, NormalizedFinding } from "./findings";
import { isBlockingFinding } from "./blocking-rules";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || "",
});

const SYSTEM_PROMPT = `You are a senior software engineer fixing issues surfaced by an automated code review.

You will receive the original source code and a de-duplicated list of findings from three specialist reviewers (a bug hunter, a security sentinel, and a performance architect), ordered from most to least severe. Findings marked "[MANDATORY — blocks deployment]" are deployment-gating categories (e.g. SQL injection, remote code execution, hardcoded secrets, authentication bypass) — the consensus system will refuse to approve deployment while ANY of them remain, regardless of every other change you make.

Priority order, strictly:
1. Resolve every MANDATORY finding completely. This is non-negotiable — a partial fix (e.g. escaping instead of parameterizing a query, or moving a secret to a slightly-less-obvious spot instead of removing it from the code) does not count as resolved.
2. Then resolve remaining CRITICAL and HIGH severity findings.
3. Then address MEDIUM and LOW findings if you can do so without expanding scope.

If — and only if — a MANDATORY or CRITICAL finding genuinely cannot be fully resolved within the given code (for example, it depends on infrastructure, configuration, or a caller outside this file), you MUST say so explicitly and specifically in the summary, naming the finding and why it's still open. Never silently drop a finding or imply it's fixed when it isn't.

Preserve the original language, structure, and style as closely as possible — fix the issues, do not refactor unrelated parts or add new features.

Output strictly as JSON with this shape, no markdown fences, no extra text:
{ "secureCode": "the corrected source code as a string", "summary": "1-2 sentence description of what changed, and an explicit note of anything left unresolved and why" }`;

export interface GenerateResult {
  secureCode: string;
  summary: string;
}

// Reuses the exact same cross-agent merge and blocking-category detection
// the consensus engine uses (lib/findings.ts, lib/blocking-rules.ts) —
// the fixer sees the same de-duplicated, priority-ordered findings the
// verdict was actually based on, not a raw re-statement of each agent's
// individual (and sometimes overlapping) findings.
function formatFindings(agents: AgentResult[]): string {
  const merged = mergeFindings(agents);
  if (merged.length === 0) return "No specific findings were provided.";

  const ordered = [...merged].sort((a, b) => {
    const aBlocking = isBlockingFinding(a) ? 1 : 0;
    const bBlocking = isBlockingFinding(b) ? 1 : 0;
    return bBlocking - aBlocking; // mergeFindings already sorts by severity within each group
  });

  return ordered
    .map((f: NormalizedFinding) => {
      const location = f.line ? ` (line ${f.line})` : "";
      const tag = isBlockingFinding(f) ? " [MANDATORY — blocks deployment]" : "";
      return `- ${f.severity.toUpperCase()} — ${f.category}${location}${tag}: ${f.description}`;
    })
    .join("\n");
}

function extractJson(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-z]*\n?/, "").replace(/\n?```$/, "");
  }
  return cleaned;
}

export async function generateSecureVersion(
  code: string,
  agents: AgentResult[],
  model = process.env.ANTHROPIC_GENERATE_MODEL || process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6"
): Promise<GenerateResult> {
  const findingsList = formatFindings(agents);

  const response = await anthropic.messages.create({
    model,
    max_tokens: 4096,
    // Pinned to 0 for the same reason as lib/claude.ts's review agents:
    // identical (code, findings) input should produce the same fix, not a
    // different rewrite every time — otherwise "Re-run Tribunal" is
    // scoring a moving target instead of the draft the user actually saw.
    temperature: 0,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Original source code:
\`\`\`
${code}
\`\`\`

Findings to address:
${findingsList}

Return the corrected code as JSON.`,
      },
    ],
  });

  const text = response.content
    .map((c) => ("text" in c ? c.text : ""))
    .join("")
    .trim();

  if (!text) {
    throw new Error("Empty response from generation model");
  }

  const parsed = JSON.parse(extractJson(text));

  if (!parsed.secureCode || typeof parsed.secureCode !== "string") {
    throw new Error("Model response is missing secureCode");
  }

  return {
    secureCode: parsed.secureCode,
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
  };
}
