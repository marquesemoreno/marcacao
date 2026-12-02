import { describe, expect, it } from "vitest";
import { leituraContabil, leituraGerencial } from "./dre-leituras";

const s = (v: Record<string, number>) => Object.entries(v).map(([codigo, centavos]) => ({ codigo, centavos }));
const dre = s({ "1": 10_000_000, "2": -600_000, "3": -3_400_000, "4": -4_200_000, "5": -300_000, "6": -150_000 });
const valores = (l: ReturnType<typeof leituraGerencial>) => l.map((d) => [d.rotulo, d.centavos, d.subtotal]);

describe("leituraGerencial (margem de contribuição)", () => {
  it("receita − variáveis = margem − fixos = operacional ± financeiro − IR = resultado", () => {
    expect(valores(leituraGerencial(dre))).toEqual([
      ["Receita bruta", 10_000_000, false],
      ["(−) Custos variáveis (deduções e custos diretos)", -4_000_000, false],
      ["Margem de contribuição", 6_000_000, true],
      ["(−) Custos fixos (despesas operacionais)", -4_200_000, false],
      ["Resultado operacional", 1_800_000, true],
      ["(±) Resultado financeiro", -300_000, false],
      ["(−) IR e CSLL", -150_000, false],
      ["Resultado líquido", 1_350_000, true],
    ]);
  });
});

describe("leituraContabil (visão contábil BR)", () => {
  it("receita líquida → lucro bruto → EBITDA → LAIR → lucro líquido", () => {
    expect(valores(leituraContabil(dre))).toEqual([
      ["Receita bruta", 10_000_000, false],
      ["(−) Deduções da receita", -600_000, false],
      ["Receita líquida", 9_400_000, true],
      ["(−) Custo dos serviços prestados", -3_400_000, false],
      ["Lucro bruto", 6_000_000, true],
      ["(−) Despesas operacionais", -4_200_000, false],
      ["EBITDA", 1_800_000, true],
      ["(±) Resultado financeiro", -300_000, false],
      ["Lucro antes do IR (LAIR)", 1_500_000, true],
      ["(−) IR e CSLL", -150_000, false],
      ["Lucro líquido", 1_350_000, true],
    ]);
  });

  it("as duas leituras terminam no mesmo resultado", () => {
    const g = leituraGerencial(dre).at(-1)!.centavos;
    const c = leituraContabil(dre).at(-1)!.centavos;
    expect(g).toBe(c);
  });

  it("cada degrau leva o percentual da receita bruta (pontos-base); sem receita, null", () => {
    expect(leituraContabil(dre)[2].pctBp).toBe(9_400);
    expect(leituraGerencial(s({ "1": 0, "2": 0, "3": 0, "4": -100, "5": 0, "6": 0 }))[0].pctBp).toBeNull();
  });
});
