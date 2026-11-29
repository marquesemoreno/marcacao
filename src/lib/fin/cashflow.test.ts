import { describe, it, expect } from "vitest";
import { weeklyProjection } from "./cashflow";
import type { OpenItem } from "./open-items";

const item = (vencimento: string, saldoCentavos: number, tipo: "R" | "P"): OpenItem => ({ vencimento, tipo, saldoCentavos, titulos: 1 });

describe("weeklyProjection", () => {
  // 29/11/2026 é domingo: a semana corrente vai de seg 23/11 a dom 29/11.
  const hoje = "2026-11-29";

  it("começa na semana de hoje (segunda a domingo) e cobre o número de semanas pedido", () => {
    const semanas = weeklyProjection([], hoje, 3);
    expect(semanas.map((s) => [s.inicio, s.fim])).toEqual([
      ["2026-11-23", "2026-11-29"],
      ["2026-11-30", "2026-12-06"],
      ["2026-12-07", "2026-12-13"],
    ]);
  });

  it("soma o que entra e o que sai em cada semana e acumula o saldo", () => {
    const semanas = weeklyProjection(
      [item("2026-11-29", 10000, "R"), item("2026-12-01", 3000, "P"), item("2026-12-02", 500, "R"), item("2026-12-08", 20000, "P")],
      hoje,
      3,
    );
    expect(semanas.map((s) => [s.receberCentavos, s.pagarCentavos, s.saldoCentavos, s.acumuladoCentavos])).toEqual([
      [10000, 0, 10000, 10000],
      [500, 3000, -2500, 7500],
      [0, 20000, -20000, -12500],
    ]);
  });

  it("deixa de fora o já vencido (vai para a idade dos vencidos) e o que passa do horizonte", () => {
    const semanas = weeklyProjection([item("2026-11-24", 999, "R"), item("2027-06-01", 999, "R")], hoje, 2);
    expect(semanas.every((s) => s.receberCentavos === 0)).toBe(true);
  });
});
