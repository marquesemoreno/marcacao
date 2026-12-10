import { describe, it, expect } from "vitest";
import { cicloFinanceiro, prazoMedio, type Quitacao } from "./prazo-medio";

const q = (chave: string, emissao: string, vencimento: string, pagoEm: string, centavos: number): Quitacao => ({ chave, nome: chave.toUpperCase(), emissao, vencimento, pagoEm, centavos });

describe("prazoMedio", () => {
  it("média ponderada pelo valor: dias da emissão ao pagamento e atraso sobre o vencimento", () => {
    const r = prazoMedio([
      q("a", "2026-01-01", "2026-01-31", "2026-01-31", 30_000), // 30 dias, em dia
      q("a", "2026-01-01", "2026-01-11", "2026-01-21", 10_000), // 20 dias, 10 de atraso
      q("b", "2026-02-01", "2026-02-11", "2026-02-06", 60_000), // 5 dias, 5 adiantado
    ]);
    // prazo = (30×300 + 20×100 + 5×600) / 1000 = 14; atraso = (0 + 10×100 − 5×600) / 1000 = −2
    expect(r).toMatchObject({ quitacoes: 3, centavos: 100_000, prazoDias: 14, atrasoDias: -2, poucosDados: false });
    expect(r.porContato.map((c) => [c.chave, c.quitacoes, c.centavos, c.prazoDias, c.atrasoDias])).toEqual([
      ["b", 1, 60_000, 5, -5],
      ["a", 2, 40_000, 28, 3],
    ]);
  });

  it("menos de 3 quitações = poucos dados, sem média (uma conta só não é prazo médio)", () => {
    const r = prazoMedio([q("a", "2026-01-01", "2026-01-31", "2026-02-10", 5_000), q("a", "2026-01-01", "2026-01-31", "2026-02-10", 5_000)]);
    expect(r).toMatchObject({ quitacoes: 2, poucosDados: true, prazoDias: null, atrasoDias: null });
  });

  it("valor zero ou negativo fica de fora", () => {
    const r = prazoMedio([q("a", "2026-01-01", "2026-01-31", "2026-01-31", 0), q("a", "2026-01-01", "2026-01-31", "2026-01-31", -100)]);
    expect(r.quitacoes).toBe(0);
    expect(r.porContato).toEqual([]);
  });
});

describe("cicloFinanceiro", () => {
  it("recebimento − pagamento: positivo = a clínica paga antes de receber (financia o próprio bolso)", () => {
    expect(cicloFinanceiro(40, 25)).toBe(15);
    expect(cicloFinanceiro(null, 25)).toBeNull();
  });
});
