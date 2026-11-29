import { describe, it, expect } from "vitest";
import { assertPeriodOpen, competenciaOf, PeriodClosedError } from "./period-lock";

describe("competenciaOf", () => {
  it("é o mês da data, no formato AAAA-MM", () => {
    expect(competenciaOf("2026-11-30")).toBe("2026-11");
    expect(competenciaOf("2027-01-01")).toBe("2027-01");
  });

  it("recusa data fora do formato AAAA-MM-DD", () => {
    expect(() => competenciaOf("30/11/2026")).toThrow();
    expect(() => competenciaOf("2026-13-01")).toThrow();
  });
});

describe("assertPeriodOpen", () => {
  const fechados = new Set(["2026-10"]);

  it("deixa lançar em mês aberto", () => {
    expect(() => assertPeriodOpen("2026-11-03", fechados)).not.toThrow();
  });

  it("barra lançamento em mês fechado e diz qual mês e onde ajustar", () => {
    expect(() => assertPeriodOpen("2026-10-31", fechados)).toThrow(PeriodClosedError);
    expect(() => assertPeriodOpen("2026-10-31", fechados)).toThrow(/10\/2026.*fechada.*mês aberto/i);
  });
});
