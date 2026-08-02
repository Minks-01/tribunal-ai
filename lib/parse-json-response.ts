// lib/parse-json-response.ts
// Shared extraction step for model responses that are expected to be JSON.
// Models sometimes wrap their JSON output in a markdown code fence despite
// being told not to — this strips that fence if present, so the result can
// be passed straight to JSON.parse. Used by both the review pipeline
// (app/api/review/route.ts) and secure-version generation (lib/generate.ts),
// which previously each had their own copy of this same logic.

export function extractJsonFromModelResponse(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-z]*\n?/, "").replace(/\n?```$/, "");
  }
  return cleaned;
}
