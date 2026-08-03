import { SEVERITY_DOT_COLOR } from "../severity-colors";

describe("SEVERITY_DOT_COLOR", () => {
  test("maps every severity level to a distinct color class", () => {
    expect(SEVERITY_DOT_COLOR.critical).toBe("bg-red-500");
    expect(SEVERITY_DOT_COLOR.high).toBe("bg-orange-500");
    expect(SEVERITY_DOT_COLOR.medium).toBe("bg-amber-400");
    expect(SEVERITY_DOT_COLOR.low).toBe("bg-stone-400");
  });
});
