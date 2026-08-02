// lib/__tests__/consensus.test.ts
import { runConsensus } from "../consensus";
import { AgentResult, Finding } from "../agents";

// Score model under test (lib/consensus.ts): start at 100, subtract per
// finding by severity (critical -30, high -15, medium -5, low -2), clamp
// to [0, 100]. Verdict is a pure threshold on that score: 70-100 DEPLOY
// (Approved), 40-69 REVIEW, 0-39 BLOCK.
function makeFinding(severity: Finding["severity"], category: string = "test", line?: number): Finding {
  return { severity, category, description: `${category} issue`, line, confidence: 0.9 };
}

function makeAgent(
  role: AgentResult["role"],
  vote: AgentResult["vote"],
  available: boolean = true,
  findings: AgentResult["findings"] = []
): AgentResult {
  const names = {
    "bug-hunter": "Bug Hunter",
    "security-sentinel": "Security Sentinel",
    "performance-architect": "Performance Architect",
  };
  const icons = {
    "bug-hunter": "🐛",
    "security-sentinel": "🔒",
    "performance-architect": "⚡",
  };
  const colors = {
    "bug-hunter": "#ef4444",
    "security-sentinel": "#f59e0b",
    "performance-architect": "#3b82f6",
  };

  return {
    role,
    name: names[role],
    icon: icons[role],
    color: colors[role],
    available,
    vote,
    findings,
    reasoning: available ? `${names[role]} reasoning` : `Agent unavailable`,
    timeMs: 1000,
    auditEvents: available ? undefined : [{ type: "AGENT_UNAVAILABLE", message: "timeout" }],
  };
}

const allSafe = () => [
  makeAgent("bug-hunter", "SAFE"),
  makeAgent("security-sentinel", "SAFE"),
  makeAgent("performance-architect", "SAFE"),
];

// ─── Weighted scoring ───────────────────────────────────────────────────────

describe("Deterministic weighted scoring", () => {
  test("No findings → score 100", () => {
    expect(runConsensus(allSafe()).score).toBe(100);
  });

  test("One critical finding → score 70 (100 - 30)", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "sql-injection", 2)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).score).toBe(70);
  });

  test("One high finding → score 85 (100 - 15)", () => {
    const agents = [
      makeAgent("bug-hunter", "CAUTION", true, [makeFinding("high", "race-condition", 5)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).score).toBe(85);
  });

  test("One medium finding → score 95 (100 - 5)", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE", true, [makeFinding("medium", "off-by-one", 3)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).score).toBe(95);
  });

  test("One low finding → score 98 (100 - 2)", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE", true, [makeFinding("low", "missing-cache", 3)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).score).toBe(98);
  });

  test("Mixed findings sum their penalties: critical+high+medium+low → 48 (100-30-15-5-2)", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [
        makeFinding("critical", "sql-injection", 2),
        makeFinding("high", "race-condition", 5),
      ]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "CAUTION", true, [
        makeFinding("medium", "n-plus-one", 10),
        makeFinding("low", "missing-cache", 20),
      ]),
    ];
    expect(runConsensus(agents).score).toBe(48);
  });

  test("Score is clamped at 0, never negative", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [
        makeFinding("critical", "a", 1),
        makeFinding("critical", "b", 2),
        makeFinding("critical", "c", 3),
      ]),
      makeAgent("security-sentinel", "CRITICAL", true, [
        makeFinding("critical", "d", 4),
        makeFinding("critical", "e", 5),
      ]),
      makeAgent("performance-architect", "CRITICAL", true, [makeFinding("critical", "f", 6)]),
    ];
    // 6 critical findings * -30 = -180, clamped to 0
    expect(runConsensus(agents).score).toBe(0);
  });

  test("Score is clamped at 100, never above (no findings is already the ceiling)", () => {
    expect(runConsensus(allSafe()).score).toBeLessThanOrEqual(100);
  });

  test("Two different-severity samples with the same vote pattern score differently", () => {
    // Regression guard: identical categorical votes must not collapse
    // onto the same score when the underlying evidence differs.
    const light = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "a", 1)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "b", 2)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const heavy = [
      makeAgent("bug-hunter", "CRITICAL", true, [
        makeFinding("critical", "a", 1),
        makeFinding("high", "c", 3),
        makeFinding("medium", "d", 4),
      ]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "b", 2)]),
      makeAgent("performance-architect", "CAUTION", true, [makeFinding("high", "e", 5)]),
    ];
    expect(runConsensus(heavy).score).toBeLessThan(runConsensus(light).score);
  });
});

// ─── Verdict thresholds ─────────────────────────────────────────────────────

describe("Verdict thresholds (pure function of score)", () => {
  test("Score 100 (no findings) → DEPLOY", () => {
    expect(runConsensus(allSafe()).decision).toBe("DEPLOY");
  });

  // Reaching exactly 70 via two high-severity findings (-15 each), rather
  // than one critical finding, keeps this test isolated to the pure score
  // threshold — no agent votes CRITICAL here. The critical+70 case is
  // covered separately below, under the vote-floor rule, where it now
  // resolves to REVIEW instead of DEPLOY.
  test("Score 70 (boundary, inclusive), no CRITICAL vote → DEPLOY", () => {
    const agents = [
      makeAgent("bug-hunter", "CAUTION", true, [makeFinding("high", "x", 1)]),
      makeAgent("security-sentinel", "CAUTION", true, [makeFinding("high", "y", 2)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(70);
    expect(c.decision).toBe("DEPLOY");
  });

  test("Score 68 (just below the DEPLOY boundary) → REVIEW", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [
        makeFinding("critical", "x", 1),
        makeFinding("low", "y", 2),
      ]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(68);
    expect(c.decision).toBe("REVIEW");
  });

  test("Score 40 (boundary, inclusive) → REVIEW", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "x", 1)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "y", 2)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(40);
    expect(c.decision).toBe("REVIEW");
  });

  test("Score 38 (just below the REVIEW boundary) → BLOCK", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [
        makeFinding("critical", "x", 1),
        makeFinding("low", "y", 2),
      ]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "z", 3)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(38);
    expect(c.decision).toBe("BLOCK");
  });

  test("Score 0 → BLOCK", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "a", 1), makeFinding("critical", "b", 2)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "c", 3), makeFinding("critical", "d", 4)]),
      makeAgent("performance-architect", "CRITICAL", true, [makeFinding("critical", "e", 5)]),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(0);
    expect(c.decision).toBe("BLOCK");
  });
});

// ─── Cross-agent deduplication feeds the score consistently ────────────────

describe("Cross-agent deduplication", () => {
  test("The same vulnerability reported under different category names by two agents counts once", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "sql-injection", 2)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.uniqueFindings).toHaveLength(1);
    expect(c.score).toBe(70); // one -30 penalty, not two
  });

  test("Findings on different lines are NOT merged, even with the same category", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "sql-injection", 2)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "sql-injection", 40)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.uniqueFindings).toHaveLength(2);
    expect(c.score).toBe(40); // two -30 penalties
  });

  test("An unavailable agent's findings never contribute to uniqueFindings or the score", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE", false, [makeFinding("critical", "should-be-ignored", 1)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.uniqueFindings).toHaveLength(0);
    expect(c.score).toBe(100);
  });
});

// ─── Partial evidence is informational only ────────────────────────────────
// The score and verdict are derived purely from normalized findings — a
// missing agent no longer applies an ad hoc score cap or forces a
// particular decision. It's still surfaced to the user via
// isPartialEvidence/partialWarning/unavailableAgents.

describe("Partial evidence (2 of 3 agents)", () => {
  test("Both available agents SAFE → score 100, DEPLOY, flagged as partial", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE", false),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(100);
    expect(c.decision).toBe("DEPLOY");
    expect(c.isPartialEvidence).toBe(true);
    expect(c.unavailableAgents).toEqual(["performance-architect"]);
    expect(c.partialWarning).toContain("1 agent(s) unavailable");
  });

  test("One available agent CRITICAL → vote floor applies the same as full quorum", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "x", 1)]),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(70);
    expect(c.decision).toBe("REVIEW");
    expect(c.voteFloorApplied).toBe(true);
    expect(c.isPartialEvidence).toBe(true);
  });
});

describe("Quorum failure (<2 agents available)", () => {
  test("1 available + 2 unavailable → still deterministic, flagged as partial", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE", false),
    ];
    const c = runConsensus(agents);
    expect(c.isPartialEvidence).toBe(true);
    expect(c.unavailableAgents).toEqual(["security-sentinel", "performance-architect"]);
    expect(c.score).toBe(100);
  });

  test("0 available → still returns a deterministic result (route.ts handles the 503 before this is reached)", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE", false),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE", false),
    ];
    const c = runConsensus(agents);
    expect(c.isPartialEvidence).toBe(true);
    expect(c.unavailableAgents).toEqual(["bug-hunter", "security-sentinel", "performance-architect"]);
    expect(c.uniqueFindings).toHaveLength(0);
  });
});

// ─── Per-agent vote grid is independent of the overall score/verdict ──────

describe("agentVotes reflects each agent's own vote regardless of overall score", () => {
  test("Unavailable agents are marked UNAVAILABLE in the vote grid", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE", false),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.agentVotes["security-sentinel"]).toBe("UNAVAILABLE");
    expect(c.agentVotes["bug-hunter"]).toBe("SAFE");
  });

  test("Available agents' own vote is preserved in the grid regardless of vote value", () => {
    const agents = [
      makeAgent("bug-hunter", "CAUTION", true, [makeFinding("high", "x", 1)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.agentVotes["bug-hunter"]).toBe("CAUTION");
  });
});

// ─── Score-driven BLOCK without any critical finding ───────────────────────
// An agent's vote reflects only its own findings. It's entirely legitimate
// for every agent to individually land on CAUTION (no single agent saw a
// critical-severity issue) while the *combined* findings across all three
// still cross the BLOCK threshold purely on volume/severity — e.g. five
// high-severity findings (-15 each) is -75 alone. The summary/warnings must
// describe this accurately instead of assuming a critical finding exists.
describe("Score-driven BLOCK can occur with zero critical findings and all-CAUTION votes", () => {
  test("Five high-severity findings across agents drive BLOCK with no gate and no critical finding", () => {
    const agents = [
      makeAgent("bug-hunter", "CAUTION", true, [makeFinding("high", "a", 1), makeFinding("high", "b", 2)]),
      makeAgent("security-sentinel", "CAUTION", true, [
        makeFinding("high", "c", 3),
        makeFinding("low", "d", 4),
        makeFinding("low", "e", 5),
      ]),
      makeAgent("performance-architect", "CAUTION", true, [
        makeFinding("high", "f", 6),
        makeFinding("high", "g", 7),
        makeFinding("low", "h", 8),
      ]),
    ];
    const c = runConsensus(agents);

    expect(c.score).toBe(19);
    expect(c.decision).toBe("BLOCK");
    expect(c.blockingFindings).toHaveLength(0);
    expect(c.agentVotes).toEqual({
      "bug-hunter": "CAUTION",
      "security-sentinel": "CAUTION",
      "performance-architect": "CAUTION",
    });

    // The summary must not claim a critical finding exists when there are
    // none (e.g. the old "0 critical findings detected" bug).
    expect(c.summary.toLowerCase()).not.toContain("critical");
    expect(c.overrideWarnings.length).toBeGreaterThan(0);
    expect(c.overrideWarnings[0].toLowerCase()).not.toContain("0 critical");
    expect(c.overrideWarnings[0]).toContain("high-severity");
    expect(c.overrideWarnings[0]).toContain("19/100");
  });

  test("A BLOCK driven purely by medium/low findings (no high, no critical) still gets an accurate, non-misleading explanation", () => {
    const agents = [
      makeAgent(
        "bug-hunter",
        "CAUTION",
        true,
        Array.from({ length: 13 }, (_, i) => makeFinding("medium", `m${i}`, i + 1))
      ),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);

    expect(c.score).toBeLessThan(40);
    expect(c.decision).toBe("BLOCK");
    expect(c.blockingFindings).toHaveLength(0);
    expect(c.summary.toLowerCase()).not.toContain("critical");
    expect(c.overrideWarnings[0].toLowerCase()).not.toContain("0 critical");
  });
});

// ─── Deployment gates ───────────────────────────────────────────────────────
// Some vulnerability classes must block deployment outright, independent
// of the numeric score. The score is still calculated and returned — it
// explains code quality — but the verdict explains deployment safety and
// a blocking finding always wins.

describe("Deployment gates override the score-driven verdict", () => {
  test("A lone SQL injection finding forces BLOCK even though its score alone would be DEPLOY", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    // Score reflects a single critical finding exactly as before...
    expect(c.score).toBe(70);
    // ...but the verdict is forced to BLOCK by the gate, not DEPLOY.
    expect(c.decision).toBe("BLOCK");
    expect(c.blockingFindings).toHaveLength(1);
    expect(c.blockingFindings[0].category).toBe("SQL Injection");
  });

  test("Differently-formatted category names still trigger the gate ('sql-injection')", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "sql-injection", 2)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).decision).toBe("BLOCK");
  });

  test("Hardcoded Secret gates deployment", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "Hardcoded Secret", 4)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).decision).toBe("BLOCK");
  });

  test("Remote Code Execution gates deployment", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "Remote Code Execution", 9)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).decision).toBe("BLOCK");
  });

  test("Authentication Bypass gates deployment", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "Authentication Bypass", 11)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    expect(runConsensus(agents).decision).toBe("BLOCK");
  });

  test("Non-blocking categories do not gate — verdict still follows the score", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE", true, [makeFinding("low", "Missing Cache", 3)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.blockingFindings).toHaveLength(0);
    expect(c.decision).toBe("DEPLOY");
  });

  test("The score is still calculated and returned even when the gate overrides the verdict", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(typeof c.score).toBe("number");
    expect(c.score).toBeGreaterThan(0);
  });

  test("overrideWarnings explains the gate explicitly", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.overrideWarnings[0]).toContain("mandatory deployment gate");
  });

  test("A blocking finding merged from two agents under different category spellings still only gates once", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "sql-injection", 2)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.blockingFindings).toHaveLength(1);
    expect(c.decision).toBe("BLOCK");
  });

  test("Two agents flagging the same gate at unrelated lines (mergeFindings correctly keeps them as separate uniqueFindings) still only gates once", () => {
    // Lines 3 and 40 are far enough apart that mergeFindings treats these
    // as two distinct occurrences (correct for scoring — see
    // findings.test.ts). But for gate reporting, both match the same
    // "sql-injection" rule, so this must still present as ONE mandatory
    // gate, not two, and the banner text must say so singularly.
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 3)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "sql-injection", 40)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    // Two genuinely distinct occurrences for scoring purposes...
    expect(c.uniqueFindings.filter((f) => f.category.toLowerCase().includes("sql"))).toHaveLength(2);
    // ...but exactly one mandatory gate for verdict/banner purposes.
    expect(c.blockingFindings).toHaveLength(1);
    expect(c.decision).toBe("BLOCK");
    expect(c.overrideWarnings[0]).toContain('"SQL Injection" is a mandatory deployment gate');
    expect(c.overrideWarnings[0]).not.toContain("2 mandatory deployment gates");
  });
});

// ─── Vote floor: a validated CRITICAL vote never coexists with DEPLOY ─────
// Architectural rule: any specialist agent's validated CRITICAL vote floors
// the verdict at REVIEW, regardless of the numeric score. This is separate
// from — and strictly weaker than — the category-based deployment gates
// above: the floor only ever raises DEPLOY to REVIEW, it never produces
// BLOCK, and BLOCK stays reserved exclusively for the fixed gate list.

describe("Vote floor: validated CRITICAL vote forces at least REVIEW", () => {
  test("A single evidence-backed CRITICAL vote at score 70 is floored to REVIEW, not DEPLOY", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "Unbounded Recursion", 1)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(70);
    expect(c.decision).toBe("REVIEW");
    expect(c.voteFloorApplied).toBe(true);
  });

  test("Every specialist is checked identically — Security Sentinel CRITICAL floors the same as Bug Hunter", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "Novel Auth Weakness", 1)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.decision).toBe("REVIEW");
    expect(c.voteFloorApplied).toBe(true);
  });

  test("Performance Architect CRITICAL floors the same as the other two", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "CRITICAL", true, [makeFinding("critical", "Unbounded Recursion", 1)]),
    ];
    const c = runConsensus(agents);
    expect(c.decision).toBe("REVIEW");
    expect(c.voteFloorApplied).toBe(true);
  });

  test("A category gate still forces BLOCK even with a CRITICAL vote present — the floor never outranks a gate", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.decision).toBe("BLOCK");
    // The floor is irrelevant once a gate has already forced BLOCK.
    expect(c.voteFloorApplied).toBe(false);
  });

  test("The floor never produces BLOCK on its own — it only ever raises DEPLOY to REVIEW", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "Unbounded Recursion", 1)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.decision).not.toBe("BLOCK");
    expect(c.decision).toBe("REVIEW");
  });

  test("A CRITICAL vote does not change anything when the score is already below DEPLOY", () => {
    // Two agents CRITICAL already drives the score to 40 (REVIEW) on its
    // own — the floor rule must not be the reason for REVIEW here, and
    // must not push it any lower (it never produces BLOCK).
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "x", 1)]),
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "y", 2)]),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.score).toBe(40);
    expect(c.decision).toBe("REVIEW");
    expect(c.voteFloorApplied).toBe(false);
  });

  test("overrideWarnings explains the floor explicitly, distinct from the generic critical-impact message", () => {
    const agents = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "Unbounded Recursion", 1)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    const floorWarning = c.overrideWarnings.find((w) => w.includes("floors the verdict"));
    expect(floorWarning).toBeDefined();
    expect(floorWarning).toContain("Bug Hunter");
    expect(floorWarning).toContain("Review Required");
  });

  test("Unavailable agents can never trigger the floor — only a validated vote from an available agent counts", () => {
    // route.ts never marks an unavailable agent CRITICAL (it synthesizes a
    // SAFE placeholder), but the check itself is defensive: an unavailable
    // agent's vote must never be able to drive the floor.
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE", false),
    ];
    const c = runConsensus(agents);
    expect(c.decision).toBe("DEPLOY");
    expect(c.voteFloorApplied).toBe(false);
  });
});

// ─── Cross-component consistency (single source of truth) ─────────────────
describe("Executive Summary and banner consistency", () => {
  test("Same-category findings reported on nearby-but-not-identical lines merge into one uniqueFinding", () => {
    // Two agents both flag a memory leak, but attribute it to slightly
    // different lines (e.g. where the resource is opened vs. where it's
    // used) — this must not surface as two separate "Memory Leak" entries.
    const agents = [
      makeAgent("bug-hunter", "CAUTION", true, [makeFinding("medium", "Memory Leak", 5)]),
      makeAgent("performance-architect", "CAUTION", true, [makeFinding("medium", "memory-leak", 6)]),
      makeAgent("security-sentinel", "SAFE"),
    ];
    const c = runConsensus(agents);
    const memoryLeakFindings = c.uniqueFindings.filter((f) => f.category.toLowerCase().includes("memory"));
    expect(memoryLeakFindings).toHaveLength(1);
    expect(memoryLeakFindings[0].sourceAgents).toEqual(["bug-hunter", "performance-architect"]);
  });

  test("overrideWarnings names the agent that actually sourced the top critical finding, not a hardcoded agent", () => {
    // Performance Architect — not Security Sentinel — reports the only
    // critical, non-blocking finding. The banner text must name the real
    // source so it can never disagree with what the agent cards show.
    const agents = [
      makeAgent("performance-architect", "CRITICAL", true, [makeFinding("critical", "Unbounded Recursion", 8)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE"),
    ];
    const c = runConsensus(agents);
    const criticalWarning = c.overrideWarnings.find((w) => w.includes("critical vulnerability"));
    expect(criticalWarning).toContain("Performance Architect");
    expect(criticalWarning).not.toContain("Security Sentinel");
  });

  test("overrideWarnings names all corroborating agents when a critical finding is merged across agents", () => {
    const agents = [
      makeAgent("performance-architect", "CRITICAL", true, [makeFinding("critical", "Unbounded Recursion", 8)]),
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "unbounded-recursion", 9)]),
      makeAgent("security-sentinel", "SAFE"),
    ];
    const c = runConsensus(agents);
    const criticalWarning = c.overrideWarnings.find((w) => w.includes("critical vulnerability"));
    expect(criticalWarning).toContain("Performance Architect and Bug Hunter");
  });
});

// ─── Panel Agreement — independence from score/decision, proven not asserted ─
// derivePanelAgreement/describePanelAgreement have their own exhaustive unit
// tests in panel-agreement.test.ts. These integration tests exist only to
// confirm runConsensus() wires it through correctly and that the SAME vote
// pattern yields the SAME panelAgreement regardless of what findings/score/
// decision result — the actual, testable proof of independence, not just an
// architectural claim.

describe("Panel Agreement is wired into runConsensus() independently of score/decision", () => {
  test("present on every result, alongside score and decision", () => {
    const c = runConsensus(allSafe());
    expect(c.panelAgreement).toBe("UNANIMOUS");
    expect(typeof c.panelAgreementReason).toBe("string");
  });

  test("same vote pattern → same panelAgreement, whether the verdict is DEPLOY or BLOCK", () => {
    // Bug Hunter CRITICAL + two SAFE is a MAJORITY vote pattern either way.
    // What differs between these two agents is only the FINDINGS attached
    // (and therefore the score and decision) — panelAgreement must not move.
    const deployLeaning = [
      makeAgent("bug-hunter", "CRITICAL", true, [makeFinding("critical", "x", 1)]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const blockLeaning = [
      makeAgent("bug-hunter", "CRITICAL", true, [
        makeFinding("critical", "x", 1),
        makeFinding("critical", "y", 2),
        makeFinding("critical", "z", 3),
        makeFinding("critical", "w", 4),
      ]),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];

    const c1 = runConsensus(deployLeaning);
    const c2 = runConsensus(blockLeaning);

    expect(c1.decision).not.toBe(c2.decision);
    expect(c1.score).not.toBe(c2.score);
    expect(c1.panelAgreement).toBe("MAJORITY");
    expect(c2.panelAgreement).toBe("MAJORITY");
    expect(c1.panelAgreement).toBe(c2.panelAgreement);
  });

  test("a mandatory gate forcing BLOCK does not change panelAgreement", () => {
    const agents = [
      makeAgent("security-sentinel", "CRITICAL", true, [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("performance-architect", "SAFE"),
    ];
    const c = runConsensus(agents);
    expect(c.decision).toBe("BLOCK");
    expect(c.panelAgreement).toBe("MAJORITY");
  });

  test("partial evidence surfaces as LIMITED_EVIDENCE, consistent with isPartialEvidence", () => {
    const agents = [
      makeAgent("bug-hunter", "SAFE"),
      makeAgent("security-sentinel", "SAFE"),
      makeAgent("performance-architect", "SAFE", false),
    ];
    const c = runConsensus(agents);
    expect(c.isPartialEvidence).toBe(true);
    expect(c.panelAgreement).toBe("LIMITED_EVIDENCE");
  });
});
