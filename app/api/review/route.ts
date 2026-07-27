// app/api/review/route.ts
import { NextRequest, NextResponse } from "next/server";
import { callAgent } from "@/lib/claude";
import { AGENTS, AgentResult, AgentKey } from "@/lib/agents";
import { runConsensus } from "@/lib/consensus";
import { validateVote } from "@/lib/vote-validator";

export async function POST(req: NextRequest) {
  try {
    const { code } = await req.json();
    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }

    // Fail fast if API key is missing — prevents cryptic 503 downstream
    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json(
        { error: "ANTHROPIC_API_KEY is not configured. Check .env.local." },
        { status: 400 }
      );
    }

    // Run 3 agents in parallel with graceful degradation
    const agentKeys: AgentKey[] = ["bug-hunter", "security-sentinel", "performance-architect"];

    const promises = agentKeys.map(async (key): Promise<AgentResult> => {
      const agent = AGENTS[key];
      const startTime = Date.now();

      try {
        const raw = await callAgent(agent.systemPrompt, code);
        const timeMs = Date.now() - startTime;

        // Parse JSON — strip markdown fences if present
        let cleaned = raw;
        if (cleaned.startsWith("```")) {
          cleaned = cleaned.replace(/^```[a-z]*\n?/, "").replace(/\n?```$/, "");
        }
        const parsed = JSON.parse(cleaned);

        const result: AgentResult = {
          role: key,
          name: agent.name,
          icon: agent.icon,
          color: agent.color,
          available: true,
          vote: parsed.vote,
          findings: parsed.findings || [],
          reasoning: parsed.reasoning || "",
          timeMs,
        };

        // Validate vote against evidence
        return validateVote(result);
      } catch (err: any) {
        const timeMs = Date.now() - startTime;
        const errorMessage = err?.message || "Unknown error";
        const errorStack = err?.stack || "No stack trace";
        const errorName = err?.name || "Error";

        // Log full error diagnostics at point of failure
        console.error(
          `[AGENT FAILURE] ${agent.name} (${key})\n` +
          `  Type: ${errorName}\n` +
          `  Message: ${errorMessage}\n` +
          `  Stack: ${errorStack}\n` +
          `  Time: ${timeMs}ms`
        );

        // Synthesize unavailable agent — never fake a vote
        const unavailableResult: AgentResult = {
          role: key,
          name: agent.name,
          icon: agent.icon,
          color: agent.color,
          available: false,
          vote: "SAFE", // placeholder; consensus ignores unavailable agents
          findings: [],
          reasoning: `Agent did not complete: ${errorMessage}`,
          timeMs,
          auditEvents: [
            {
              type: "AGENT_UNAVAILABLE",
              message: `${errorName}: ${errorMessage} (${timeMs}ms)`,
            },
          ],
        };

        return unavailableResult;
      }
    });

    const agentResults = await Promise.all(promises);

    // Quorum check
    const availableCount = agentResults.filter(a => a.available).length;
    if (availableCount < 2) {
      const failed = agentResults.filter(a => !a.available);

      // Build detailed failure report for the response
      const failureDetails = failed.map(a => ({
        agent: a.name,
        reason: a.reasoning,
        audit: a.auditEvents,
      }));

      console.error(
        `[QUORUM FAILURE] Only ${availableCount} of 3 agents responded.\n` +
        failed.map(a => `  - ${a.name}: ${a.reasoning}`).join("\n")
      );

      return NextResponse.json(
        {
          error: `Tribunal cannot reach quorum. Only ${availableCount} of 3 agents responded.`,
          failureDetails,
          agents: agentResults,
        },
        { status: 503 }
      );
    }

    const consensus = runConsensus(agentResults);

    return NextResponse.json({
      agents: agentResults,
      consensus,
    });
  } catch (err: any) {
    console.error("Review error:", err);
    return NextResponse.json(
      { error: err?.message || "Unknown error" },
      { status: 500 }
    );
  }
}
