import { describe, expect, it } from "vitest";
import { cruzarMes, type EntradaCruzamento } from "./cruzamento";

const entrada: EntradaCruzamento = {
  convenios: { "1": "PARTICULAR", "2": "UNIMED SALVADOR", "3": "BRADESCO SAUDE" },
  // [data, convênio, valor em reais] como vem da ponte
  guias: [
    ["2026-11-03", "1", 300],
    ["2026-11-04", "1", 200],
    ["2026-11-05", "2", 1_000],
    ["2026-11-06", "2", 500],
    ["2026-11-07", "3", 800],
  ],
  notas: [
    { tomadorTipo: "PF", tomadorDocumento: null, tomadorNome: null, valorCentavos: 30_000 },
    { tomadorTipo: "PJ", tomadorDocumento: "11111111000111", tomadorNome: "UNIMED DE SALVADOR COOP", valorCentavos: 150_000 },
    { tomadorTipo: "PJ", tomadorDocumento: "99999999000199", tomadorNome: "EMPRESA X LTDA", valorCentavos: 10_000 },
  ],
  recebidos: [
    { valorCentavos: 120_000, descricao: "TED RECEBIDA UNIMED" },
    { valorCentavos: 40_000, descricao: "PIX RECEBIDO MARIA" },
  ],
};

describe("cruzarMes", () => {
  const r = cruzarMes(entrada);

  it("totais do mês: faturado (guias), notas emitidas e recebido no banco", () => {
    expect(r.totais).toEqual({ faturadoCentavos: 280_000, notasCentavos: 190_000, recebidoCentavos: 160_000 });
  });

  it("por convênio: faturado × nota × recebido, com o que falta", () => {
    expect(r.porConvenio).toEqual([
      { nome: "UNIMED SALVADOR", faturadoCentavos: 150_000, notaCentavos: 150_000, recebidoCentavos: 120_000, semNotaCentavos: 0, naoRecebidoCentavos: 30_000 },
      { nome: "BRADESCO SAUDE", faturadoCentavos: 80_000, notaCentavos: 0, recebidoCentavos: 0, semNotaCentavos: 80_000, naoRecebidoCentavos: 80_000 },
      // Particular: nota = notas de pessoa física; recebido não dá para separar por paciente.
      { nome: "PARTICULAR", faturadoCentavos: 50_000, notaCentavos: 30_000, recebidoCentavos: null, semNotaCentavos: 20_000, naoRecebidoCentavos: null },
    ]);
  });

  it("nota para tomador que não é convênio faturado vai em 'outros'", () => {
    expect(r.notasOutrosCentavos).toBe(10_000);
  });

  it("achados em linguagem de gente, do maior para o menor", () => {
    expect(r.achados).toEqual([
      "BRADESCO SAUDE: R$ 800,00 faturados sem nota emitida.",
      "UNIMED SALVADOR: R$ 300,00 faturados ainda não entraram no banco neste mês.",
      "Particular: R$ 200,00 de atendimentos sem nota (faturado R$ 500,00, notas para pessoa física R$ 300,00).",
    ]);
  });

  it("nada faturado nem emitido: sem achados", () => {
    const vazio = cruzarMes({ convenios: {}, guias: [], notas: [], recebidos: [] });
    expect(vazio.porConvenio).toEqual([]);
    expect(vazio.achados).toEqual([]);
  });

  it("o mesmo recebimento não conta para dois convênios", () => {
    const r2 = cruzarMes({
      convenios: { "2": "UNIMED SALVADOR", "4": "UNIMED NACIONAL" },
      guias: [
        ["2026-11-05", "2", 100],
        ["2026-11-05", "4", 100],
      ],
      notas: [],
      recebidos: [{ valorCentavos: 10_000, descricao: "TED UNIMED" }],
    });
    const soma = r2.porConvenio.reduce((s, c) => s + (c.recebidoCentavos ?? 0), 0);
    expect(soma).toBe(10_000);
  });
});
