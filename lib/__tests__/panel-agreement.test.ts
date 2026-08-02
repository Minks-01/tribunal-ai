// lib/__tests__/panel-agreement.test.ts
import { derivePanelAgreement, describePanelAgreement } from "../panel-agreement";
import { AgentResult } from "../agents";

function makeAgent(
  role: AgentResult["role"],
  vote: AgentResult["vote"],
  available: boolean = true
): AgentResult {
  const names = {
    "bug-hunter": "Bug Hunter",
    "security-sentinel": "Security Sentinel",
    "performance-architect": "Performance Architect",
  };

  return {
    role,
    name: names[role],
    icon: "x",
    color: "#000000",
    available,
    vote,
    findings: [],
    reasoning: available ? "reasoning" : "Agent unavailable",
    timeMs: 1000,
  };
}

const allThree = (
  a: AgentResult["vote"],
  b: AgentResult["vote"],
  c: AgentResult["vote"]
): AgentResult[] => [
  makeAgent("bug-hunter", a),
  makeAgent("security-sentinel", b),
  makeAgent("performance-architect", c),
];

// ─── UNANIMOUS ──────────────────────────────────────────────────────────────

describe("UNANIMOUS — all available agents share the same vote", () => {
  test("all SAFE", () => {
    expect(derivePanelAgreement(allThree("SAFE", "SAFE", "SAFE"))).toBe("UNANIMOUS");
  });

  test("all CAUTION", () => {
    expect(derivePanelAgreement(allThree("CAUTION", "CAUTION", "CAUTION"))).toBe("UNANIMOUS");
  });

  test("all CRITICAL", () => {
    expect(derivePanelAgreement(allThree("CRITICAL", "CRITICAL", "CRITICAL"))).toBe("UNANIMOUS");
  });
});

// ─── MAJORITY ───────────────────────────────────────────────────────────────

describe("MAJORITY — exactly two distinct votes among available agents", () => {
  test("adjacent split: SAFE, SAFE, CAUTION", () => {
    expect(derivePanelAgreement(allThree("SAFE", "SAFE", "CAUTION"))).toBe("MAJORITY");
  });

  test("adjacent split: CAUTION, CAUTION, CRITICAL", () => {
    expect(derivePanelAgreement(allThree("CAUTION", "CAUTION", "CRITICAL"))).toBe("MAJORITY");
  });

  // This is the specific, intentional design decision from this feature's
  // review: the gap between SAFE and CRITICAL is NOT treated as a stronger
  // disagreement than an adjacent gap. Panel Agreement counts distinct
  // opinions only — it never measures how far apart they are. That
  // magnitude is already visible in the vote grid and findings.
  test("wide split is still MAJORITY, not SPLIT: SAFE, SAFE, CRITICAL", () => {
    expect(derivePanelAgreement(allThree("SAFE", "SAFE", "CRITICAL"))).toBe("MAJORITY");
  });

  test("MAJORITY regardless of which two agents form the pair", () => {
    expect(derivePanelAgreement(allThree("SAFE", "CRITICAL", "CRITICAL"))).toBe("MAJORITY");
    expect(derivePanelAgreement(allThree("CRITICAL", "SAFE", "SAFE"))).toBe("MAJORITY");
  });
});

// ─── SPLIT ──────────────────────────────────────────────────────────────────

describe("SPLIT — all three available agents have different votes", () => {
  test("one of each vote value", () => {
    expect(derivePanelAgreement(allThree("SAFE", "CAUTION", "CRITICAL"))).toBe("SPLIT");
  });

  test("SPLIT regardless of order", () => {
    expect(derivePanelAgreement(allThree("CRITICAL", "SAFE", "CAUTION"))).toBe("SPLIT");
  });
});

// ─── LIMITED_EVIDENCE ───────────────────────────────────────────────────────

describe("LIMITED_EVIDENCE — fewer than three agents available, overrides all other states", () => {
  test("two available, disagreeing", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "CRITICAL"),
      makeAgent("performance-architect", "SAFE", false),
    ];
    expect(derivePanelAgreement(agents)).toBe("LIMITED_EVIDENCE");
  });

  test("two available, agreeing — still LIMITED_EVIDENCE, not UNANIMOUS", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE", false),
    ];
    expect(derivePanelAgreement(agents)).toBe("LIMITED_EVIDENCE");
  });

  test("one available", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE", false),
    ];
    expect(derivePanelAgreement(agents)).toBe("LIMITED_EVIDENCE");
  });

  test("zero available", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE", false),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE", false),
    ];
    expect(derivePanelAgreement(agents)).toBe("LIMITED_EVIDENCE");
  });
});

// ─── describePanelAgreement — structured text, no severity language ───────

describe("describePanelAgreement", () => {
  test("UNANIMOUS names the shared vote", () => {
    const agents = allThree("CAUTION", "CAUTION", "CAUTION");
    const text = describePanelAgreement("UNANIMOUS", agents);
    expect(text).toContain("CAUTION");
    expect(text.toLowerCase()).toContain("all three");
  });

  test("MAJORITY names the majority pair and the dissenter, with their actual votes", () => {
    const agents = allThree("SAFE", "SAFE", "CRITICAL");
    const text = describePanelAgreement("MAJORITY", agents);
    expect(text).toContain("Bug Hunter");
    expect(text).toContain("Security Sentinel");
    expect(text).toContain("Performance Architect");
    expect(text).toContain("SAFE");
    expect(text).toContain("CRITICAL");
  });

  test("MAJORITY correctly identifies the dissenter regardless of position", () => {
    const agents = allThree("CRITICAL", "SAFE", "SAFE");
    const text = describePanelAgreement("MAJORITY", agents);
    // Bug Hunter is the dissenter here — must be named as not agreeing, not
    // lumped into the majority.
    expect(text).toMatch(/Bug Hunter.*did not|did not.*Bug Hunter/);
  });

  test("SPLIT names all three agents and their distinct votes", () => {
    const agents = allThree("SAFE", "CAUTION", "CRITICAL");
    const text = describePanelAgreement("SPLIT", agents);
    expect(text).toContain("Bug Hunter: SAFE");
    expect(text).toContain("Security Sentinel: CAUTION");
    expect(text).toContain("Performance Architect: CRITICAL");
  });

  test("LIMITED_EVIDENCE states the actual available count", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE", false),
    ];
    const text = describePanelAgreement("LIMITED_EVIDENCE", agents);
    expect(text).toContain("1 of 3");
  });

  test("no description ever characterizes disagreement severity", () => {
    // Guards against regressions that reintroduce judgment language this
    // feature deliberately excludes — severity belongs to the score,
    // verdict, and vote grid, not to Panel Agreement's own text.
    const bannedWords = ["minor", "significant", "severe", "wildly", "strongly", "concerning"];
    const cases: [ReturnType<typeof derivePanelAgreement>, AgentResult[]][] = [
      ["UNANIMOUS", allThree("SAFE", "SAFE", "SAFE")],
      ["MAJORITY", allThree("SAFE", "SAFE", "CRITICAL")],
      ["SPLIT", allThree("SAFE", "CAUTION", "CRITICAL")],
      ["LIMITED_EVIDENCE", [makeAgent("bug-hunter", "SAFE"), makeAgent("security-sentinel", "SAFE", false), makeAgent("performance-architect", "SAFE", false)]],
    ];

    for (const [agreement, agents] of cases) {
      const text = describePanelAgreement(agreement, agents).toLowerCase();
      for (const word of bannedWords) {
        expect(text).not.toContain(word);
      }
    }
  });
});
