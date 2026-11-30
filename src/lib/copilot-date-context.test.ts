import { describe, expect, it } from "vitest";
import { copilotDateContext } from "./copilot-date-context";

describe("copilotDateContext", () => {
  it("diz a data de hoje no fuso da clínica, com dia da semana e AAAA-MM-DD", () => {
    // 30/11/2026 00:30 em São Paulo = 03:30 UTC (segunda-feira).
    const ctx = copilotDateContext(new Date("2026-11-30T03:30:00Z"));
    expect(ctx).toContain("segunda-feira, 30 de novembro de 2026");
    expect(ctx).toContain("2026-11-30");
  });

  it("usa o fuso de São Paulo e não o UTC na virada do dia", () => {
    // 01/12 01:00 UTC ainda é 30/11 22:00 em São Paulo.
    expect(copilotDateContext(new Date("2026-12-01T01:00:00Z"))).toContain("2026-11-30");
  });

  it("lista os próximos 7 dias para o modelo resolver 'quinta', 'amanhã' etc.", () => {
    const ctx = copilotDateContext(new Date("2026-11-30T15:00:00Z"));
    expect(ctx).toContain("amanhã: terça-feira 2026-12-01");
    expect(ctx).toContain("quinta-feira 2026-12-03");
  });
});
