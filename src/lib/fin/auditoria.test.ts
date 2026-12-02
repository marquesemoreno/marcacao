import { describe, expect, it } from "vitest";
import { auditarLancamentos, type TituloAuditoria } from "./auditoria";

const hoje = "2026-12-10";
const t = (p: Partial<TituloAuditoria> & { id: string }): TituloAuditoria => ({
  descricao: "Conta",
  etapa: "APROVADO",
  vencimento: "2026-12-20",
  forma: "BOLETO",
  valorCentavos: 10_000,
  grupoChave: "forn-1",
  temBaixa: false,
  rateios: [{ conta: "3.1 Energia", grupoDre: "DESPESA_OCUPACAO", centroCustoId: "c1" }],
  ...p,
});
const tipos = (r: ReturnType<typeof auditarLancamentos>, id: string) => r.filter((a) => a.tituloId === id).map((a) => a.tipo);

describe("auditarLancamentos", () => {
  it("conta em dia e certinha não gera achado", () => {
    expect(auditarLancamentos([t({ id: "a" })], hoje, { temCentros: true })).toEqual([]);
  });

  it("débito automático ou cartão vencido sem pagamento = baixa faltando", () => {
    const r = auditarLancamentos([t({ id: "a", forma: "DEBITO_AUTOMATICO", vencimento: "2026-12-05" }), t({ id: "b", forma: "CARTAO_CREDITO", vencimento: "2026-12-01" })], hoje, { temCentros: true });
    expect(tipos(r, "a")).toEqual(["BAIXA_FALTANDO"]);
    expect(tipos(r, "b")).toEqual(["BAIXA_FALTANDO"]);
  });

  it("outras formas vencidas = vencido sem baixa, com os dias", () => {
    const r = auditarLancamentos([t({ id: "a", vencimento: "2026-12-07" })], hoje, { temCentros: true });
    expect(r).toEqual([{ tituloId: "a", tipo: "VENCIDO_SEM_BAIXA", gravidade: "ALTA", texto: "Venceu em 07/12/2026 (3 dias) e não tem pagamento." }]);
  });

  it("paga, conciliada ou cancelada não conta como vencida", () => {
    const r = auditarLancamentos(
      [t({ id: "a", etapa: "PAGO", vencimento: "2026-12-01" }), t({ id: "b", etapa: "CONCILIADO", vencimento: "2026-12-01" }), t({ id: "c", etapa: "CANCELADO", vencimento: "2026-12-01" })],
      hoje,
      { temCentros: true },
    );
    expect(r).toEqual([]);
  });

  it("pagamento parcial vencido avisa o que falta", () => {
    const r = auditarLancamentos([t({ id: "a", vencimento: "2026-12-01", temBaixa: true })], hoje, { temCentros: true });
    expect(tipos(r, "a")).toEqual(["PAGO_EM_PARTE"]);
  });

  it("conta de receita ou transferência numa conta a pagar = grupo errado", () => {
    const r = auditarLancamentos([t({ id: "a", rateios: [{ conta: "1.1 Consultas", grupoDre: "RECEITA_BRUTA", centroCustoId: "c1" }] })], hoje, { temCentros: true });
    expect(r).toMatchObject([{ tituloId: "a", tipo: "GRUPO_ERRADO" }]);
  });

  it("sem centro de custo só acusa quando a empresa tem centros", () => {
    const sem = t({ id: "a", rateios: [{ conta: "3.1 Energia", grupoDre: "DESPESA_OCUPACAO", centroCustoId: null }] });
    expect(tipos(auditarLancamentos([sem], hoje, { temCentros: true }), "a")).toEqual(["SEM_CENTRO"]);
    expect(auditarLancamentos([sem], hoje, { temCentros: false })).toEqual([]);
  });

  it("valor fora da média do mesmo fornecedor (3 ou mais anteriores)", () => {
    const hist = ["h1", "h2", "h3"].map((id) => t({ id, etapa: "PAGO", valorCentavos: 10_000, vencimento: "2026-11-01" }));
    const alta = t({ id: "x", valorCentavos: 25_000 });
    const baixa = t({ id: "y", valorCentavos: 4_000 });
    const normal = t({ id: "z", valorCentavos: 13_000 });
    const r = auditarLancamentos([...hist, alta, baixa, normal], hoje, { temCentros: true });
    expect(tipos(r, "x")).toEqual(["VALOR_FORA_DA_MEDIA"]);
    expect(r.find((a) => a.tituloId === "x")?.texto).toBe("R$ 250,00 é 2,5× o valor de costume deste fornecedor (R$ 100,00).");
    expect(tipos(r, "y")).toEqual(["VALOR_FORA_DA_MEDIA"]);
    expect(tipos(r, "z")).toEqual([]);
  });

  it("sem histórico suficiente não compara", () => {
    const r = auditarLancamentos([t({ id: "h1", valorCentavos: 10_000 }), t({ id: "h2", valorCentavos: 10_000 }), t({ id: "x", valorCentavos: 90_000 })], hoje, { temCentros: true });
    expect(r).toEqual([]);
  });

  it("ordena: mais grave primeiro", () => {
    const r = auditarLancamentos(
      [t({ id: "s", rateios: [{ conta: "3.1", grupoDre: "DESPESA_OCUPACAO", centroCustoId: null }] }), t({ id: "v", vencimento: "2026-12-01" })],
      hoje,
      { temCentros: true },
    );
    expect(r.map((a) => a.tipo)).toEqual(["VENCIDO_SEM_BAIXA", "SEM_CENTRO"]);
  });
});
