import { describe, expect, it } from "vitest";
import { metaDoMes, pontoEquilibrio, progressoMeta, gastosDoMes, type Meta } from "./metas";

// Receita 100 mil; deduções −6 mil; custos diretos −34 mil (MC = 60 mil, 60%); despesas −42 mil; financeiro −3 mil.
const secoes = (v: Record<string, number>) => Object.entries(v).map(([codigo, centavos]) => ({ codigo, centavos }));
const base = secoes({ "1": 10_000_000, "2": -600_000, "3": -3_400_000, "4": -4_200_000, "5": -300_000, "6": 0 });

describe("pontoEquilibrio", () => {
  it("fixos ÷ margem de contribuição %", () => {
    const r = pontoEquilibrio(base)!;
    expect(r.margemBp).toBe(6_000); // 60%
    expect(r.fixosCentavos).toBe(4_500_000);
    expect(r.faturamentoCentavos).toBe(7_500_000); // 45 mil ÷ 0,6
    expect(r.folgaCentavos).toBe(2_500_000);
  });

  it("financeiro positivo (rendimento) não reduz os fixos", () => {
    const r = pontoEquilibrio(secoes({ "1": 10_000_000, "2": 0, "3": -5_000_000, "4": -2_000_000, "5": 100_000, "6": 0 }))!;
    expect(r.fixosCentavos).toBe(2_000_000);
    expect(r.faturamentoCentavos).toBe(4_000_000);
  });

  it("sem receita ou com margem zero/negativa não há ponto de equilíbrio", () => {
    expect(pontoEquilibrio(secoes({ "1": 0, "2": 0, "3": 0, "4": -100, "5": 0, "6": 0 }))).toBeNull();
    expect(pontoEquilibrio(secoes({ "1": 1_000, "2": 0, "3": -1_200, "4": -100, "5": 0, "6": 0 }))).toBeNull();
  });
});

describe("gastosDoMes", () => {
  it("tudo o que sai entre a receita bruta e o resultado (deduções, custos, despesas, financeiro, IR)", () => {
    expect(gastosDoMes(base)).toBe(8_500_000);
  });
});

describe("metaDoMes", () => {
  const metas: Meta[] = [
    { mes: "PADRAO", receitaCentavos: 9_000_000, resultadoCentavos: 1_000_000, gastoMaxCentavos: null },
    { mes: "2026-12", receitaCentavos: 12_000_000, resultadoCentavos: null, gastoMaxCentavos: 8_000_000 },
  ];
  it("a do mês vence a padrão", () => {
    expect(metaDoMes(metas, "2026-12")).toEqual(metas[1]);
  });
  it("sem a do mês, vale a padrão; sem nenhuma, null", () => {
    expect(metaDoMes(metas, "2026-11")).toEqual(metas[0]);
    expect(metaDoMes([], "2026-11")).toBeNull();
  });
});

describe("progressoMeta", () => {
  it("mês fechado: percentual e atingida ou não", () => {
    expect(progressoMeta(9_000_000, 10_000_000, { sentido: "ALCANCAR" })).toEqual({ pctBp: 9_000, projecaoCentavos: null, situacao: "ABAIXO" });
    expect(progressoMeta(10_500_000, 10_000_000, { sentido: "ALCANCAR" })).toMatchObject({ situacao: "ATINGIDA" });
  });

  it("mês aberto: projeta no ritmo dos dias corridos", () => {
    // dia 10 de 30, já fez 40 mil → no ritmo, 120 mil.
    const r = progressoMeta(4_000_000, 10_000_000, { sentido: "ALCANCAR", dia: 10, diasNoMes: 30 });
    expect(r).toEqual({ pctBp: 4_000, projecaoCentavos: 12_000_000, situacao: "NO_RITMO" });
    expect(progressoMeta(2_000_000, 10_000_000, { sentido: "ALCANCAR", dia: 10, diasNoMes: 30 }).situacao).toBe("FORA_DO_RITMO");
  });

  it("teto de gasto: passar do teto é estourar", () => {
    expect(progressoMeta(8_500_000, 8_000_000, { sentido: "NAO_PASSAR" }).situacao).toBe("ESTOUROU");
    expect(progressoMeta(7_000_000, 8_000_000, { sentido: "NAO_PASSAR" }).situacao).toBe("DENTRO");
    // no ritmo, vai passar
    expect(progressoMeta(4_000_000, 8_000_000, { sentido: "NAO_PASSAR", dia: 10, diasNoMes: 30 }).situacao).toBe("VAI_ESTOURAR");
  });

  it("começo do mês (antes do dia 7): não projeta, situação neutra", () => {
    // dia 2 de 31: multiplicar por 15 inventaria número (e o aluguel cai de uma vez).
    expect(progressoMeta(1_800_000, 3_000_000, { sentido: "ALCANCAR", dia: 2, diasNoMes: 31 })).toEqual({ pctBp: 6_000, projecaoCentavos: null, situacao: "EM_ANDAMENTO" });
    expect(progressoMeta(1_600_000, 2_000_000, { sentido: "NAO_PASSAR", dia: 6, diasNoMes: 31 })).toMatchObject({ projecaoCentavos: null, situacao: "EM_ANDAMENTO" });
    // já passou do teto ou bateu a meta: vale mesmo no começo.
    expect(progressoMeta(2_100_000, 2_000_000, { sentido: "NAO_PASSAR", dia: 2, diasNoMes: 31 }).situacao).toBe("ESTOUROU");
    expect(progressoMeta(3_100_000, 3_000_000, { sentido: "ALCANCAR", dia: 2, diasNoMes: 31 }).situacao).toBe("ATINGIDA");
    expect(progressoMeta(1_000_000, 3_000_000, { sentido: "ALCANCAR", dia: 7, diasNoMes: 31 }).projecaoCentavos).toBe(4_428_571);
  });

  it("meta zero ou negativa não tem percentual", () => {
    expect(progressoMeta(100, 0, { sentido: "ALCANCAR" }).pctBp).toBeNull();
  });
});
