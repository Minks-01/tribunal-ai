import { truncate, whyBlocked, nextStepFor } from "../executive-summary-text";
import { ConsensusResult } from "../consensus";
import { NormalizedFinding } from "../findings";

function makeFinding(overrides: Partial<NormalizedFinding> = {}): NormalizedFinding {
  return {
    severity: "medium",
    category: "test-category",
    description: "test description",
    confidence: 0.9,
    sourceAgents: ["bug-hunter"],
    ...overrides,
  };
}

function makeConsensus(overrides: Partial<ConsensusResult> = {}): ConsensusResult {
  return {
    decision: "REVIEW",
    score: 60,
    summary: "",
    overrideWarnings: [],
    agentVotes: {
      "bug-hunter": "SAFE",
      "security-sentinel": "SAFE",
      "performance-architect": "SAFE",
    },
    reasoning: "",
    isPartialEvidence: false,
    unavailableAgents: [],
    uniqueFindings: [],
    blockingFindings: [],
    voteFloorApplied: false,
    panelAgreement: "UNANIMOUS",
    panelAgreementReason: "",
    ...overrides,
  };
}

describe("truncate", () => {
  test("returns text unchanged when at or under the limit", () => {
    expect(truncate("short text", 80)).toBe("short text");
    expect(truncate("exact", 5)).toBe("exact");
  });

  test("truncates at a word boundary and appends an ellipsis when over the limit", () => {
    const text = "This description is definitely longer than the truncation limit allows";
    const result = truncate(text, 20);
    expect(result.length).toBeLessThanOrEqual(21); // 20 chars + ellipsis, word-boundary trim may go shorter
    expect(result.endsWith("…")).toBe(true);
    expect(result).not.toContain(" …"); // no dangling space before the ellipsis
  });

  test("does not cut a word in half", () => {
    const result = truncate("one two three four five", 10);
    // Every word in the result (minus the ellipsis) must be a complete
    // word from the original string, not a fragment.
    const words = result.replace("…", "").trim().split(" ").filter(Boolean);
    for (const w of words) {
      expect("one two three four five".split(" ")).toContain(w);
    }
  });
});

describe("whyBlocked", () => {
  test("prefers the first override warning when any exist", () => {
    const consensus = makeConsensus({
      overrideWarnings: ["Gate warning text", "Second warning"],
    });
    expect(whyBlocked(consensus)).toBe("Gate warning text");
  });

  test("reports a clean result when there are no findings and no warnings", () => {
    const consensus = makeConsensus({ uniqueFindings: [] });
    expect(whyBlocked(consensus)).toContain("clean result");
  });

  test("DEPLOY with findings mentions the finding count as minor and non-blocking", () => {
    const consensus = makeConsensus({
      decision: "DEPLOY",
      uniqueFindings: [makeFinding()],
    });
    expect(whyBlocked(consensus)).toContain("1 minor finding was noted");
  });

  test("DEPLOY with multiple findings pluralizes correctly", () => {
    const consensus = makeConsensus({
      decision: "DEPLOY",
      uniqueFindings: [makeFinding(), makeFinding()],
    });
    expect(whyBlocked(consensus)).toContain("2 minor findings were noted");
  });

  test("BLOCK with findings and no warnings names the deployment bar", () => {
    const consensus = makeConsensus({
      decision: "BLOCK",
      uniqueFindings: [makeFinding()],
    });
    expect(whyBlocked(consensus)).toContain("did not meet the bar for deployment");
  });

  test("REVIEW with findings and no warnings asks for a reviewer", () => {
    const consensus = makeConsensus({
      decision: "REVIEW",
      uniqueFindings: [makeFinding()],
    });
    expect(whyBlocked(consensus)).toContain("a reviewer should weigh in");
  });
});

describe("nextStepFor", () => {
  test("BLOCK recommends fixing and re-running", () => {
    expect(nextStepFor("BLOCK")).toBe(
      "Fix the issues above, then generate a secure version and re-run the tribunal."
    );
  });

  test("REVIEW recommends getting a teammate to look", () => {
    expect(nextStepFor("REVIEW")).toBe("Get a teammate to review the findings above before deploying.");
  });

  test("DEPLOY confirms there's nothing blocking", () => {
    expect(nextStepFor("DEPLOY")).toBe("No blocking issues. Clear to deploy.");
  });
});
