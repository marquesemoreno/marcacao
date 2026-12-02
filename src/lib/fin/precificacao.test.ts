import { describe, expect, it } from "vitest";
import { analisarPreco, baseDoMes, precoMinimo, type Procedimento } from "./precificacao";

const secoes = (v: Record<string, number>) => Object.entries(v).map(([codigo, centavos]) => ({ codigo, centavos }));
// Receita 100 mil; deduções (impostos) −6 mil; despesas fixas −40 mil; financeiro −2 mil.
const mes = secoes({ "1": 10_000_000, "2": -600_000, "3": -3_000_000, "4": -4_000_000, "5": -200_000, "6": 0 });

const proc: Procedimento = { duracaoMin: 30, insumosCentavos: 2_000, repasseBp: 4_000, repasseFixoCentavos: 0 };

describe("baseDoMes", () => {
  it("custo do minuto = fixos ÷ minutos de sala; deduções em % da receita", () => {
    const b = baseDoMes(mes, 42_000)!; // 42 mil minutos de sala no mês
    expect(b.fixosCentavos).toBe(4_200_000);
    expect(b.custoMinutoCentavos).toBe(100); // R$ 1,00 por minuto
    expect(b.deducoesBp).toBe(600); // 6%
  });
  it("sem minuto de sala cadastrado, não há custo de sala; sem receita, sem base", () => {
    expect(baseDoMes(mes, 0)!.custoMinutoCentavos).toBeNull();
    expect(baseDoMes(secoes({ "1": 0 }), 1000)).toBeNull();
  });
});

describe("analisarPreco", () => {
  const base = { custoMinutoCentavos: 100, deducoesBp: 600 };
  it("preço − deduções − repasse − insumos = margem de contribuição; − sala = resultado", () => {
    const r = analisarPreco(proc, 30_000, base); // R$ 300
    expect(r).toEqual({
      precoCentavos: 30_000,
      deducoesCentavos: 1_800, // 6%
      repasseCentavos: 12_000, // 40%
      insumosCentavos: 2_000,
      margemContribuicaoCentavos: 14_200,
      custoSalaCentavos: 3_000, // 30 min × R$ 1
      resultadoCentavos: 11_200,
      margemBp: 3_733,
    });
  });
  it("repasse fixo soma ao percentual; sem custo de sala, sala fica null e o resultado é a MC", () => {
    const r = analisarPreco({ ...proc, repasseBp: 0, repasseFixoCentavos: 5_000 }, 20_000, { custoMinutoCentavos: null, deducoesBp: 0 });
    expect(r.repasseCentavos).toBe(5_000);
    expect(r.custoSalaCentavos).toBeNull();
    expect(r.resultadoCentavos).toBe(13_000);
  });
  it("prejuízo aparece negativo", () => {
    expect(analisarPreco(proc, 5_000, base).resultadoCentavos).toBeLessThan(0);
  });
});

describe("precoMinimo", () => {
  const base = { custoMinutoCentavos: 100, deducoesBp: 600 };
  it("o preço que deixa exatamente a margem-alvo (arredonda para cima)", () => {
    // custos fixos do procedimento: 2.000 insumos + 3.000 sala = 5.000; variáveis: 6% + 40% = 46%; alvo 20% → 5.000 / 0,34
    const p = precoMinimo(proc, base, 2_000)!;
    expect(p).toBe(14_706);
    expect(analisarPreco(proc, p, base).margemBp).toBeGreaterThanOrEqual(2_000);
  });
  it("alvo impossível (variáveis + alvo ≥ 100%) não tem preço", () => {
    expect(precoMinimo({ ...proc, repasseBp: 8_000 }, base, 2_000)).toBeNull();
  });
});
