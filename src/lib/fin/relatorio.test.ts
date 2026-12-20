import { describe, expect, it } from "vitest";
import { abertosDoErp, abertosDoConecta, baixadoNoMes, caixaPorMes, resultadoResumido } from "./relatorio";

describe("resultadoResumido", () => {
  it("variável = deduções + custos diretos; fixo = despesas; operacional para antes do financeiro", () => {
    const s = (codigo: string, centavos: number) => ({ codigo, centavos });
    expect(resultadoResumido([s("1", 10_000), s("2", -1_000), s("3", -3_000), s("4", -4_000), s("5", -500), s("6", -200)])).toEqual({
      faturamentoCentavos: 10_000,
      variavelCentavos: 4_000,
      fixoCentavos: 4_000,
      operacionalCentavos: 2_000,
    });
  });
});

describe("caixaPorMes", () => {
  it("todo mês pedido aparece, sem transferência nem mês de fora", () => {
    const mov = (data: string, valorCentavos: number, tipo = "BAIXA") => ({ data, tipo, valorCentavos });
    expect(caixaPorMes([mov("2026-10-31", 500), mov("2026-11-01", -200), mov("2026-11-30", 900), mov("2026-11-10", 9_999, "TRANSFERENCIA"), mov("2026-08-01", 7)], ["2026-09", "2026-10", "2026-11"])).toEqual([
      { mes: "2026-09", entrouCentavos: 0, saiuCentavos: 0, saldoCentavos: 0 },
      { mes: "2026-10", entrouCentavos: 500, saiuCentavos: 0, saldoCentavos: 500 },
      { mes: "2026-11", entrouCentavos: 900, saiuCentavos: 200, saldoCentavos: 700 },
    ]);
  });
});

describe("baixadoNoMes", () => {
  it("separa pago e recebido, desconta estorno e ignora movimento sem conta", () => {
    const mov = (data: string, natureza: string | null, valorCentavos: number) => ({ data, natureza, valorCentavos });
    expect(baixadoNoMes([mov("2026-11-02", "PAGAR", -800), mov("2026-11-03", "PAGAR", 300), mov("2026-11-04", "RECEBER", 1_000), mov("2026-11-05", null, -50), mov("2026-10-31", "PAGAR", -99)], "2026-11")).toEqual({ pagoCentavos: 500, recebidoCentavos: 1_000 });
  });
});

describe("contas em aberto", () => {
  it("Conecta: conta pelo que falta pagar; vence hoje não está atrasada", () => {
    const p = (natureza: string, vencimento: string, valorCentavos: number, quitadoCentavos = 0) => ({ natureza, vencimento, valorCentavos, quitadoCentavos });
    expect(abertosDoConecta([p("PAGAR", "2026-12-19", 1_000, 400), p("PAGAR", "2026-12-20", 500), p("PAGAR", "2026-12-01", 300, 300), p("RECEBER", "2026-12-01", 70)], "2026-12-20")).toEqual({
      pagar: { quantidade: 2, centavos: 1_100, atrasadas: 1, atrasadoCentavos: 600 },
      receber: { quantidade: 1, centavos: 70, atrasadas: 1, atrasadoCentavos: 70 },
    });
  });
  it("sistema da clínica: soma os títulos de cada linha", () => {
    const i = (tipo: "R" | "P", vencimento: string, saldoCentavos: number, titulos: number) => ({ tipo, vencimento, saldoCentavos, titulos });
    expect(abertosDoErp([i("R", "2026-12-01", 900, 3), i("R", "2027-01-01", 100, 1)], "2026-12-20")).toEqual({
      pagar: { quantidade: 0, centavos: 0, atrasadas: 0, atrasadoCentavos: 0 },
      receber: { quantidade: 4, centavos: 1_000, atrasadas: 3, atrasadoCentavos: 900 },
    });
  });
});
