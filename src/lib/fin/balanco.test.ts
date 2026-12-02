import { describe, expect, it } from "vitest";
import { depreciacao, montarBalanco, type Bem } from "./balanco";

// R$ 12.000, residual R$ 2.000, 10 meses → R$ 1.000/mês, começando no mês seguinte à compra.
const bem: Bem = { valorCentavos: 1_200_000, residualCentavos: 200_000, vidaUtilMeses: 10, aquisicao: "2026-03-15", baixa: null };

describe("depreciacao", () => {
  it("linear, a partir do mês seguinte à compra", () => {
    expect(depreciacao(bem, "2026-03")).toEqual({ mensalCentavos: 100_000, acumuladaCentavos: 0, liquidoCentavos: 1_200_000 });
    expect(depreciacao(bem, "2026-04").acumuladaCentavos).toBe(100_000);
    expect(depreciacao(bem, "2026-08")).toMatchObject({ acumuladaCentavos: 500_000, liquidoCentavos: 700_000 });
  });
  it("para no valor residual", () => {
    expect(depreciacao(bem, "2030-01")).toMatchObject({ acumuladaCentavos: 1_000_000, liquidoCentavos: 200_000 });
  });
  it("bem baixado (vendido/descartado) sai do balanço", () => {
    expect(depreciacao({ ...bem, baixa: "2026-06-10" }, "2026-07").liquidoCentavos).toBe(0);
    expect(depreciacao({ ...bem, baixa: "2026-06-10" }, "2026-05").liquidoCentavos).toBe(1_000_000);
  });
  it("comprado depois do mês pedido não aparece", () => {
    expect(depreciacao(bem, "2026-02").liquidoCentavos).toBe(0);
  });
  it("centavos que sobram da divisão caem no último mês", () => {
    const b = { ...bem, valorCentavos: 1_000, residualCentavos: 0, vidaUtilMeses: 3 }; // 333,33…
    expect(depreciacao(b, "2026-04").acumuladaCentavos).toBe(333);
    expect(depreciacao(b, "2026-06").acumuladaCentavos).toBe(1_000);
  });
});

describe("montarBalanco", () => {
  it("ativo × passivo; o patrimônio líquido fecha a diferença; grupos com total", () => {
    const b = montarBalanco([
      { grupo: "AC", rotulo: "Bancos", centavos: 5_000_000 },
      { grupo: "AC", rotulo: "Contas a receber", centavos: 3_000_000 },
      { grupo: "ANC", rotulo: "Imobilizado líquido", centavos: 7_000_000 },
      { grupo: "PC", rotulo: "Contas a pagar", centavos: 2_000_000 },
      { grupo: "PNC", rotulo: "Empréstimo", centavos: 4_000_000 },
      { grupo: "PL", rotulo: "Capital social", centavos: 1_000_000 },
    ]);
    expect(b.ativoCentavos).toBe(15_000_000);
    expect(b.passivoCentavos).toBe(6_000_000);
    expect(b.plCentavos).toBe(9_000_000);
    // Capital informado + "lucros acumulados e ajustes" para fechar.
    expect(b.grupos.PL.itens.map((i) => [i.rotulo, i.centavos])).toEqual([
      ["Capital social", 1_000_000],
      ["Lucros acumulados e ajustes (diferença)", 8_000_000],
    ]);
    expect(b.grupos.AC.totalCentavos).toBe(8_000_000);
  });
  it("PL negativo (passivo a descoberto) aparece negativo", () => {
    expect(montarBalanco([{ grupo: "PC", rotulo: "Contas a pagar", centavos: 100 }]).plCentavos).toBe(-100);
  });
});
