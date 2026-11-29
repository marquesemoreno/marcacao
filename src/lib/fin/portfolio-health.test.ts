import { describe, it, expect } from "vitest";
import { portfolioHealth, type HealthInput } from "./portfolio-health";

const base: HealthInput = {
  hoje: "2026-11-29",
  ponte: "ok",
  ultimaBaixa: "2026-11-27",
  mes: "2026-10",
  contasSemClassificacao: 0,
  receitaCentavos: 200_000_00,
  resultadoCentavos: 30_000_00,
  vencidoPagarCentavos: 0,
};

describe("portfolioHealth", () => {
  it("verde quando a leitura está em dia, tudo classificado e o mês deu lucro", () => {
    expect(portfolioHealth(base)).toEqual({ cor: "verde", alertas: [] });
  });

  it("cinza quando a ponte da clínica ainda não tem as rotas do financeiro", () => {
    const h = portfolioHealth({ ...base, ponte: "unavailable" });
    expect(h.cor).toBe("cinza");
    expect(h.alertas[0].texto).toMatch(/não está conectado/);
  });

  it("vermelho quando a ponte não responde, sem julgar números que não leu", () => {
    const h = portfolioHealth({ ...base, ponte: "error", resultadoCentavos: -1 });
    expect(h.cor).toBe("vermelho");
    expect(h.alertas).toHaveLength(1);
  });

  it("baixas paradas: amarelo depois de 7 dias, vermelho depois de 30", () => {
    expect(portfolioHealth({ ...base, ultimaBaixa: "2026-11-22" }).cor).toBe("verde");
    const amarelo = portfolioHealth({ ...base, ultimaBaixa: "2026-11-20" });
    expect(amarelo.cor).toBe("amarelo");
    expect(amarelo.alertas[0].texto).toBe("Sem baixa no sistema há 9 dias");
    expect(portfolioHealth({ ...base, ultimaBaixa: "2026-10-10" }).cor).toBe("vermelho");
    expect(portfolioHealth({ ...base, ultimaBaixa: null }).alertas[0].texto).toBe("Nenhuma baixa no sistema");
  });

  it("contas sem classificação deixam amarelo", () => {
    const h = portfolioHealth({ ...base, contasSemClassificacao: 3 });
    expect(h.cor).toBe("amarelo");
    expect(h.alertas[0].texto).toBe("3 contas sem classificação na DRE");
  });

  it("prejuízo no mês deixa vermelho e diz o mês", () => {
    const h = portfolioHealth({ ...base, resultadoCentavos: -5_000_00 });
    expect(h.cor).toBe("vermelho");
    expect(h.alertas[0].texto).toBe("Prejuízo em out/26");
  });

  it("mês sem receita lançada deixa amarelo e não fala em prejuízo", () => {
    const h = portfolioHealth({ ...base, receitaCentavos: 0, resultadoCentavos: -2_000_00 });
    expect(h.cor).toBe("amarelo");
    expect(h.alertas.map((a) => a.texto)).toEqual(["Sem receita lançada em out/26"]);
  });

  it("vencido a pagar deixa amarelo", () => {
    expect(portfolioHealth({ ...base, vencidoPagarCentavos: 1_500_00 }).alertas[0].texto).toBe("Contas a pagar vencidas em aberto");
  });

  it("junta os alertas, o mais grave primeiro, e a cor é a do mais grave", () => {
    const h = portfolioHealth({ ...base, contasSemClassificacao: 1, resultadoCentavos: -1_00, ultimaBaixa: "2026-11-15" });
    expect(h.cor).toBe("vermelho");
    expect(h.alertas.map((a) => a.nivel)).toEqual(["vermelho", "amarelo", "amarelo"]);
    expect(h.alertas[2].texto).toBe("1 conta sem classificação na DRE");
  });
});
