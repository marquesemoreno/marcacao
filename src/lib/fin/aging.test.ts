import { describe, it, expect } from "vitest";
import { agingBuckets } from "./aging";
import type { OpenItem } from "./open-items";

const item = (vencimento: string, saldoCentavos: number, tipo: "R" | "P" = "R", titulos = 1): OpenItem => ({
  vencimento,
  tipo,
  saldoCentavos,
  titulos,
});

describe("agingBuckets", () => {
  const hoje = "2026-11-29";

  it("separa o vencido por idade: 1–30, 31–60, 61–90, 91–180 e mais de 180 dias", () => {
    const aging = agingBuckets(
      [
        item("2026-11-28", 1000), // 1 dia
        item("2026-10-30", 2000), // 30 dias
        item("2026-10-29", 3000), // 31 dias
        item("2026-08-31", 4000), // 90 dias
        item("2026-06-01", 5000), // 181 dias
      ],
      hoje,
    );
    expect(aging.receber.map((f) => [f.faixa, f.centavos])).toEqual([
      ["1–30", 3000],
      ["31–60", 3000],
      ["61–90", 4000],
      ["91–180", 0],
      ["180+", 5000],
    ]);
    expect(aging.receber.reduce((s, f) => s + f.centavos, 0)).toBe(15000);
  });

  it("o que vence hoje ou depois não é vencido; receber e pagar ficam separados", () => {
    const aging = agingBuckets([item("2026-11-29", 999), item("2026-12-10", 999), item("2026-11-01", 700, "P", 3)], hoje);
    expect(aging.receber.every((f) => f.centavos === 0)).toBe(true);
    expect(aging.pagar[0]).toEqual({ faixa: "1–30", centavos: 700, titulos: 3 });
  });
});
