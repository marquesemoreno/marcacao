import { describe, it, expect } from "vitest";
import { DEFAULT_CHART, isInDre, parentCode, validateChart } from "./chart-of-accounts";

describe("plano de contas padrão (modelo Sinergia, plano §4.5)", () => {
  it("é consistente: códigos únicos, toda conta filha tem pai, grupos válidos", () => {
    expect(validateChart(DEFAULT_CHART)).toEqual([]);
  });

  it("tem as contas que a DRE de clínica precisa", () => {
    const byCode = new Map(DEFAULT_CHART.map((c) => [c.codigo, c]));
    expect(byCode.get("1.2")).toMatchObject({ nome: "Consultas convênio", grupoDre: "RECEITA_BRUTA" });
    expect(byCode.get("2.2")).toMatchObject({ nome: "Glosas de convênio", grupoDre: "DEDUCAO" });
    expect(byCode.get("3.1")).toMatchObject({ grupoDre: "CUSTO_DIRETO" });
    expect(byCode.get("3.3")).toMatchObject({ nome: "Taxas de cartão (MDR)" });
    expect(byCode.get("8")).toMatchObject({ grupoDre: "TRANSFERENCIA" });
  });

  it("contas de grupo não recebem lançamento; as folhas recebem", () => {
    const byCode = new Map(DEFAULT_CHART.map((c) => [c.codigo, c]));
    expect(byCode.get("1")?.aceitaLancamento).toBe(false);
    expect(byCode.get("1.1")?.aceitaLancamento).toBe(true);
  });
});

describe("validateChart", () => {
  it("aponta código repetido, pai que não existe e conta de grupo aceitando lançamento", () => {
    const problems = validateChart([
      { codigo: "1", nome: "Receita", grupoDre: "RECEITA_BRUTA", aceitaLancamento: true },
      { codigo: "1.1", nome: "A", grupoDre: "RECEITA_BRUTA", aceitaLancamento: true },
      { codigo: "1.1", nome: "B", grupoDre: "RECEITA_BRUTA", aceitaLancamento: true },
      { codigo: "9.1", nome: "Órfã", grupoDre: "DESPESA_ADMIN", aceitaLancamento: true },
    ]);
    expect(problems).toEqual([
      "1.1: código repetido",
      "9.1: conta pai 9 não existe",
      "1: tem contas filhas, então não pode receber lançamento",
    ]);
  });
});

describe("parentCode e isInDre", () => {
  it("o pai de 4.2 é 4; conta raiz não tem pai", () => {
    expect(parentCode("4.2")).toBe("4");
    expect(parentCode("4")).toBeNull();
  });

  it("transferências e não operacional ficam fora da DRE", () => {
    expect(isInDre("TRANSFERENCIA")).toBe(false);
    expect(isInDre("NAO_OPERACIONAL")).toBe(false);
    expect(isInDre("DEDUCAO")).toBe(true);
  });
});
