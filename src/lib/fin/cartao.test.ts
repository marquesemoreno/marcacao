import { describe, expect, it } from "vitest";
import { agruparFaturas, vencimentoFatura } from "./cartao";

describe("vencimentoFatura (2d)", () => {
  // Fecha dia 5, vence dia 12: fatura vence no mesmo mês do fechamento.
  it("compra antes do fechamento entra na fatura do mês", () => {
    expect(vencimentoFatura("2026-12-04", 5, 12)).toBe("2026-12-12");
  });
  it("compra no dia do fechamento vai para a fatura seguinte", () => {
    expect(vencimentoFatura("2026-12-05", 5, 12)).toBe("2027-01-12");
  });
  it("compra depois do fechamento vai para a fatura seguinte", () => {
    expect(vencimentoFatura("2026-11-20", 5, 12)).toBe("2026-12-12");
  });
  // Fecha dia 25, vence dia 3: vence no mês seguinte ao fechamento.
  it("vencimento menor que o fechamento cai no mês seguinte", () => {
    expect(vencimentoFatura("2026-12-10", 25, 3)).toBe("2027-01-03");
    expect(vencimentoFatura("2026-12-25", 25, 3)).toBe("2027-02-03");
  });
  it("data inválida ou dias fora de 1–28 dão null", () => {
    expect(vencimentoFatura("2026-13-01", 5, 12)).toBeNull();
    expect(vencimentoFatura("2026-12-04", 0, 12)).toBeNull();
    expect(vencimentoFatura("2026-12-04", 5, 29)).toBeNull();
  });
});

describe("agruparFaturas (2d)", () => {
  const t = (o: Partial<Parameters<typeof agruparFaturas>[0][number]>) => ({
    id: "x", cartaoId: "c1", vencimento: "2026-12-12", etapa: "APROVADO", faltaCentavos: 100, podePagar: true, ...o,
  });
  it("junta por cartão e vencimento, soma o que falta e conta as que aguardam aprovação", () => {
    const r = agruparFaturas([
      t({ id: "a" }),
      t({ id: "b", faltaCentavos: 250, etapa: "RASCUNHO", podePagar: false }),
      t({ id: "c", vencimento: "2027-01-12" }),
      t({ id: "d", cartaoId: "c2" }),
    ]);
    expect(r.map((f) => [f.cartaoId, f.vencimento, f.itens.map((i) => i.id), f.totalCentavos, f.aguardando])).toEqual([
      ["c1", "2026-12-12", ["a", "b"], 350, 1],
      ["c2", "2026-12-12", ["d"], 100, 0],
      ["c1", "2027-01-12", ["c"], 100, 0],
    ]);
  });
  it("deixa de fora sem cartão, canceladas e já quitadas", () => {
    expect(agruparFaturas([t({ cartaoId: null }), t({ etapa: "CANCELADO" }), t({ faltaCentavos: 0, podePagar: false }), t({ vencimento: null })])).toEqual([]);
  });
});
