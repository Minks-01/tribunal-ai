// lib/claude.ts
import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || "",
});

export async function callAgent(
  systemPrompt: string,
  userCode: string,
  model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6"
): Promise<string> {
  const response = await anthropic.messages.create({
    model,
    max_tokens: 4096,
    // Pinned to 0: the consensus engine's scoring is a pure, deterministic
    // function of the findings it's given, but that guarantee is worthless
    // if the findings themselves vary between two calls on identical code.
    // Without this, re-analyzing an unchanged file (e.g. "Re-run Tribunal"
    // right after generating a secure version) can silently surface a
    // different verdict purely from sampling noise, not from any real
    // change in the code.
    temperature: 0,
    system: systemPrompt,
    messages: [
      {
        role: "user",
        content: `Analyze this source code and return ONLY the requested JSON. No markdown fences, no extra text.

\`\`\`
${userCode}
\`\`\``,
      },
    ],
  });

  const text = response.content
    .map((c) => ("text" in c ? c.text : ""))
    .join("")
    .trim();

  if (!text) {
    throw new Error("Empty response from Claude");
  }

  return text;
}
