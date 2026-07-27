// app/api/generate/route.ts
import { NextRequest, NextResponse } from "next/server";
import { generateSecureVersion } from "@/lib/generate";
import { AgentResult } from "@/lib/agents";

export async function POST(req: NextRequest) {
  try {
    const { code, agents } = await req.json();

    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }
    if (!Array.isArray(agents)) {
      return NextResponse.json({ error: "Missing findings" }, { status: 400 });
    }

    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json(
        { error: "ANTHROPIC_API_KEY is not configured. Check .env.local." },
        { status: 400 }
      );
    }

    const result = await generateSecureVersion(code, agents as AgentResult[]);

    return NextResponse.json(result);
  } catch (err: any) {
    console.error("Generate error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to generate secure version" },
      { status: 500 }
    );
  }
}
