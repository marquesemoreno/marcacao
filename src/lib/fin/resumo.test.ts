import { describe, expect, it } from "vitest";
import { resumoFinanceiro } from "./resumo";

const t = (etapa: string, vencimento: string | null, valorCentavos = 10_000) => ({ etapa, vencimento, valorCentavos });

describe("resumoFinanceiro", () => {
  const hoje = "2026-12-10";

  it("conta documentos da caixa que ainda pedem ação", () => {
    const r = resumoFinanceiro([], [{ status: "RECEBIDO" }, { status: "LIDO" }, { status: "PENDENTE_INFO" }, { status: "CLASSIFICADO" }, { status: "DESCARTADO" }, { status: "DUPLICADO" }], hoje);
    expect(r.caixa).toEqual({ paraLancar: 2, aguardandoInfo: 1 });
  });

  it("soma o que aguarda aprovação", () => {
    const r = resumoFinanceiro([t("AGUARDANDO_APROVACAO", "2026-12-20", 5_000), t("AGUARDANDO_APROVACAO", null, 2_500), t("RASCUNHO", "2026-12-20")], [], hoje);
    expect(r.aprovacao).toEqual({ quantidade: 2, valorCentavos: 7_500 });
  });

  it("separa vencidas, próximos 7 dias e o mês, só das contas em aberto", () => {
    const r = resumoFinanceiro(
      [
        t("APROVADO", "2026-12-09", 1_000), // vencida
        t("AGENDADO", "2026-12-10", 2_000), // hoje: próximos 7 dias
        t("RASCUNHO", "2026-12-16", 4_000), // 7º dia contando hoje
        t("APROVADO", "2026-12-18", 8_000), // fora dos 7 dias, mas no mês
        t("PAGO", "2026-12-05", 100_000), // paga: fora
        t("CANCELADO", "2026-12-11", 100_000), // cancelada: fora
        t("CONCILIADO", "2026-12-11", 100_000), // fora
        t("APROVADO", "2027-01-02", 16_000), // mês que vem
        t("REJEITADO", null, 32_000), // sem vencimento: só no total em aberto
      ],
      [],
      hoje,
    );
    expect(r.vencidas).toEqual({ quantidade: 1, valorCentavos: 1_000 });
    expect(r.proximos7).toEqual({ quantidade: 2, valorCentavos: 6_000 });
    expect(r.noMes).toEqual({ quantidade: 4, valorCentavos: 15_000 });
    expect(r.emAberto).toEqual({ quantidade: 6, valorCentavos: 63_000 });
  });

  it("vencem hoje, em até 3 dias e em até 7 dias (janelas que se somam, contando hoje)", () => {
    const r = resumoFinanceiro(
      [
        t("APROVADO", "2026-12-09", 1), // vencida: fora das janelas
        t("APROVADO", "2026-12-10", 10), // hoje
        t("RASCUNHO", "2026-12-12", 100), // 3º dia contando hoje
        t("AGENDADO", "2026-12-13", 1_000), // 4º dia: só nos 7
        t("PAGO", "2026-12-10", 99_999), // paga: fora
      ],
      [],
      hoje,
    );
    expect(r.vencemHoje).toEqual({ quantidade: 1, valorCentavos: 10 });
    expect(r.proximos3).toEqual({ quantidade: 2, valorCentavos: 110 });
    expect(r.proximos7).toEqual({ quantidade: 3, valorCentavos: 1_110 });
  });

  it("vira o mês e o ano no limite dos 7 dias", () => {
    const r = resumoFinanceiro([t("APROVADO", "2027-01-03"), t("APROVADO", "2027-01-04")], [], "2026-12-28");
    expect(r.proximos7.quantidade).toBe(1);
    expect(r.noMes.quantidade).toBe(0);
  });
});
