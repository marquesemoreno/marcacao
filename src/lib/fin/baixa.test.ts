import { describe, expect, it } from "vitest";
import { baixaNoLancamento, calcularBaixa, depoisDeEnviar, saldoParcela, statusTitulo } from "./baixa";

describe("calcularBaixa", () => {
  it("pagamento exato quita", () => {
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 100_000 })).toEqual({ ok: true, principalCentavos: 100_000, quita: true, novoSaldoCentavos: 0 });
  });

  it("desconto entra no principal; juros e multa não abatem a dívida", () => {
    // Paga R$ 950 com R$ 50 de desconto → quita R$ 1.000.
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 95_000, descontoCentavos: 5_000 })).toMatchObject({ ok: true, principalCentavos: 100_000, quita: true });
    // Paga R$ 1.023 com R$ 20 de multa e R$ 3 de juros → quita R$ 1.000.
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 102_300, multaCentavos: 2_000, jurosCentavos: 300 })).toMatchObject({ ok: true, principalCentavos: 100_000, quita: true });
  });

  it("pagamento menor fica parcial", () => {
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 40_000 })).toEqual({ ok: true, principalCentavos: 40_000, quita: false, novoSaldoCentavos: 60_000 });
  });

  it("recusa pagar mais do que falta sem dizer o porquê (juros/multa)", () => {
    const r = calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 100_500 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/juros ou multa/);
  });

  it("recusa valores inválidos", () => {
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 0 }).ok).toBe(false);
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 10.5 }).ok).toBe(false);
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 1_000, descontoCentavos: -1 }).ok).toBe(false);
    expect(calcularBaixa({ saldoCentavos: 0, pagoCentavos: 1_000 })).toEqual({ ok: false, erro: "Esta parcela já está paga." });
    // Juros maiores que o pago: o principal ficaria zero ou negativo.
    expect(calcularBaixa({ saldoCentavos: 100_000, pagoCentavos: 1_000, jurosCentavos: 1_000 }).ok).toBe(false);
  });
});

describe("saldoParcela", () => {
  it("valor menos o principal das baixas que não foram estornadas", () => {
    const baixas = [
      { id: "m1", principalCentavos: 30_000, estornoDeId: null },
      { id: "m2", principalCentavos: 20_000, estornoDeId: null },
      { id: "e2", principalCentavos: -20_000, estornoDeId: "m2" }, // estorno de m2
    ];
    expect(saldoParcela(100_000, baixas)).toBe(70_000);
  });
});

describe("statusTitulo", () => {
  it("todas quitadas → QUITADO; alguma paga em parte → PARCIAL; nenhuma → ABERTO", () => {
    expect(statusTitulo(["QUITADA", "QUITADA"])).toBe("QUITADO");
    expect(statusTitulo(["QUITADA", "ABERTA"])).toBe("PARCIAL");
    expect(statusTitulo(["PARCIAL"])).toBe("PARCIAL");
    expect(statusTitulo(["ABERTA"])).toBe("ABERTO");
    expect(statusTitulo(["CANCELADA"])).toBe("CANCELADO");
  });
});

describe("baixaNoLancamento", () => {
  const ok = { data: "2026-12-01", hoje: "2026-12-02", pagoCentavos: 10_000, valorCentavos: 10_000, contaBancariaId: "cb1" };
  it("aceita pagamento até hoje, na conta escolhida", () => {
    expect(baixaNoLancamento(ok)).toEqual({ ok: true });
    expect(baixaNoLancamento({ ...ok, data: "2026-12-02" })).toEqual({ ok: true });
    expect(baixaNoLancamento({ ...ok, pagoCentavos: 4_000 })).toEqual({ ok: true });
  });
  it("recusa data futura, sem conta, valor zero ou maior que a conta", () => {
    expect(baixaNoLancamento({ ...ok, data: "2026-12-03" })).toMatchObject({ ok: false });
    expect(baixaNoLancamento({ ...ok, data: "01/12/2026" })).toMatchObject({ ok: false });
    expect(baixaNoLancamento({ ...ok, contaBancariaId: "" })).toMatchObject({ ok: false });
    expect(baixaNoLancamento({ ...ok, pagoCentavos: 0 })).toMatchObject({ ok: false });
    expect(baixaNoLancamento({ ...ok, pagoCentavos: 10_001 })).toMatchObject({ ok: false });
  });
});

describe("depoisDeEnviar", () => {
  it("aprovada já paga; parada na aprovação guarda o pagamento para depois", () => {
    expect(depoisDeEnviar("APROVADO")).toBe("pagar");
    expect(depoisDeEnviar("AGUARDANDO_APROVACAO")).toBe("aguardar");
    expect(depoisDeEnviar("RASCUNHO")).toBe("aguardar");
  });
});
