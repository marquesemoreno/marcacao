import { describe, expect, it } from "vitest";
import { conferenciaDiaria, provaDiferenca, sugerirCasamentos } from "./conciliacao";

const linha = (id: string, data: string, valorCentavos: number, descricao: string | null = null) => ({ id, data, valorCentavos, descricao });
const mov = (id: string, dataCaixa: string, valorCentavos: number) => ({ id, dataCaixa, valorCentavos });
const parcela = (id: string, vencimento: string, saldoCentavos: number, contraparte: string | null = null, natureza: "PAGAR" | "RECEBER" = "PAGAR") => ({ id, vencimento, saldoCentavos, contraparte, descricao: "conta", natureza });

describe("sugerirCasamentos", () => {
  it("casa linha com pagamento já lançado de mesmo valor, data próxima, um para um", () => {
    const s = sugerirCasamentos([linha("L1", "2026-12-05", -100_000), linha("L2", "2026-12-06", -100_000)], [mov("M1", "2026-12-05", -100_000), mov("M2", "2026-12-07", -100_000)], []);
    expect(s).toEqual([
      { linhaId: "L1", tipo: "MOVIMENTO", alvoId: "M1", regra: "VALOR_DATA", confiancaBp: 9500 },
      { linhaId: "L2", tipo: "MOVIMENTO", alvoId: "M2", regra: "VALOR_DATA", confiancaBp: 9000 },
    ]);
  });

  it("não casa sinal trocado, valor diferente nem fora da janela de 3 dias", () => {
    expect(sugerirCasamentos([linha("L1", "2026-12-05", 100_000)], [mov("M1", "2026-12-05", -100_000)], [])).toEqual([]);
    expect(sugerirCasamentos([linha("L1", "2026-12-05", -100_001)], [mov("M1", "2026-12-05", -100_000)], [])).toEqual([]);
    expect(sugerirCasamentos([linha("L1", "2026-12-01", -100_000)], [mov("M1", "2026-12-05", -100_000)], [])).toEqual([]);
  });

  it("saída sem lançamento: sugere pagar a conta em aberto de mesmo valor perto do vencimento", () => {
    const s = sugerirCasamentos([linha("L1", "2026-12-10", -45_000, "PIX ENVIADO LIMPEZA TOTAL")], [], [parcela("P1", "2026-12-12", 45_000, "Limpeza Total Serviços Ltda"), parcela("P2", "2026-12-10", 99_000)]);
    expect(s).toEqual([{ linhaId: "L1", tipo: "PARCELA", alvoId: "P1", regra: "VALOR_DATA", confiancaBp: 9000 }]);
  });

  it("nome do fornecedor na descrição sobe a confiança; sem nome, mais baixa", () => {
    const comNome = sugerirCasamentos([linha("L1", "2026-12-10", -45_000, "PIX LIMPEZA TOTAL")], [], [parcela("P1", "2026-12-10", 45_000, "Limpeza Total Serviços")]);
    const semNome = sugerirCasamentos([linha("L1", "2026-12-10", -45_000, "PIX ENVIADO")], [], [parcela("P1", "2026-12-10", 45_000, "Limpeza Total Serviços")]);
    expect(comNome[0].confiancaBp).toBeGreaterThan(semNome[0].confiancaBp);
    expect(semNome[0].confiancaBp).toBe(8500);
  });

  it("empate entre duas contas iguais: sugere, mas com confiança baixa (pede conferência)", () => {
    const s = sugerirCasamentos([linha("L1", "2026-12-10", -45_000)], [], [parcela("P1", "2026-12-10", 45_000), parcela("P2", "2026-12-10", 45_000)]);
    expect(s).toHaveLength(1);
    expect(s[0].confiancaBp).toBeLessThanOrEqual(6000);
  });

  it("entrada não casa com conta a pagar", () => {
    expect(sugerirCasamentos([linha("L1", "2026-12-10", 45_000)], [], [parcela("P1", "2026-12-10", 45_000)])).toEqual([]);
  });

  it("entrada sem lançamento: sugere receber a conta a receber de mesmo valor; nome do cliente sobe a confiança", () => {
    const s = sugerirCasamentos([linha("L1", "2026-12-10", 30_000, "PIX RECEBIDO DRA MARINA")], [], [parcela("P1", "2026-12-10", 30_000, "Dra. Marina Souza", "RECEBER"), parcela("P2", "2026-12-10", 30_000)]);
    expect(s).toEqual([{ linhaId: "L1", tipo: "PARCELA", alvoId: "P1", regra: "VALOR_DATA", confiancaBp: 9500 }]);
  });

  it("saída não casa com conta a receber", () => {
    expect(sugerirCasamentos([linha("L1", "2026-12-10", -30_000)], [], [parcela("P1", "2026-12-10", 30_000, null, "RECEBER")])).toEqual([]);
  });

  it("pagamento já lançado tem prioridade sobre conta em aberto", () => {
    const s = sugerirCasamentos([linha("L1", "2026-12-10", -45_000)], [mov("M1", "2026-12-11", -45_000)], [parcela("P1", "2026-12-10", 45_000)]);
    expect(s).toEqual([{ linhaId: "L1", tipo: "MOVIMENTO", alvoId: "M1", regra: "VALOR_DATA", confiancaBp: 9000 }]);
  });
});

describe("provaDiferenca", () => {
  it("saldo do Conecta = inicial + movimentos até a data; diferença com o banco e o que explica", () => {
    const p = provaDiferenca({
      saldoInicialCentavos: 600_000,
      ate: "2026-12-10",
      saldoBancoCentavos: 533_760,
      movimentos: [
        { valorCentavos: -100_000, data: "2026-12-05", conciliado: true },
        { valorCentavos: -20_000, data: "2026-12-08", conciliado: false }, // lançado, ainda não saiu no banco
        { valorCentavos: -5_000, data: "2026-12-11", conciliado: false }, // depois da data: fora
      ],
      linhas: [
        { valorCentavos: -100_000, data: "2026-12-05", status: "CONCILIADA" },
        { valorCentavos: 235_050, data: "2026-12-06", status: "PENDENTE" },
        { valorCentavos: -1_290, data: "2026-12-07", status: "PENDENTE" },
        { valorCentavos: -200_000, data: "2026-12-09", status: "IGNORADA" },
      ],
    });
    expect(p.saldoConectaCentavos).toBe(480_000);
    expect(p.diferencaCentavos).toBe(53_760);
    expect(p.linhasSemLancamento).toEqual({ quantidade: 2, somaCentavos: 233_760 });
    expect(p.movimentosSemExtrato).toEqual({ quantidade: 1, somaCentavos: -20_000 });
    expect(p.linhasIgnoradas).toEqual({ quantidade: 1, somaCentavos: -200_000 });
    // banco − Conecta = sem lançamento − sem extrato + ignoradas
    expect(p.diferencaCentavos).toBe(233_760 - -20_000 + -200_000);
    expect(p.fechou).toBe(false);
  });

  it("sem saldo do banco não há prova", () => {
    expect(provaDiferenca({ saldoInicialCentavos: 0, ate: "2026-12-10", saldoBancoCentavos: null, movimentos: [], linhas: [] }).diferencaCentavos).toBeNull();
  });
});

describe("conferenciaDiaria", () => {
  const base = {
    saldoInicialCentavos: 600_000,
    saldoInicialData: "2026-12-01",
    inicio: "2026-12-01",
    ate: "2026-12-10",
    movimentos: [
      { valorCentavos: -100_000, data: "2026-12-03", conciliado: true },
      { valorCentavos: -20_000, data: "2026-12-08", conciliado: false }, // lançado 3 dias depois de sair do banco
      { valorCentavos: -9_000, data: "2026-12-12", conciliado: false }, // depois do período
    ],
    linhas: [
      { valorCentavos: -100_000, data: "2026-12-03", status: "CONCILIADA" },
      { valorCentavos: -20_000, data: "2026-12-05", status: "PENDENTE" },
      { valorCentavos: -7_000, data: "2026-12-11", status: "PENDENTE" }, // depois da data do saldo: fora
    ],
  };
  const dif = (r: ReturnType<typeof conferenciaDiaria>) => r!.dias.map((d) => [d.data, d.bancoCentavos, d.conectaCentavos, d.diferencaCentavos]);

  it("saldo de fim de dia do banco (de trás para frente) e do Conecta, só nos dias com movimento e no último", () => {
    const r = conferenciaDiaria({ ...base, saldoBancoCentavos: 480_000 });
    expect(dif(r)).toEqual([
      ["2026-12-03", 500_000, 500_000, 0],
      ["2026-12-05", 480_000, 500_000, -20_000],
      ["2026-12-08", 480_000, 480_000, 0],
      ["2026-12-10", 480_000, 480_000, 0],
    ]);
    expect(r!.comecouEm).toBeNull();
  });

  it("diferença que não volta a zero: marca o dia em que começou e o que mudou nele; o último dia bate com a prova", () => {
    const e = { ...base, saldoBancoCentavos: 478_710, linhas: [...base.linhas, { valorCentavos: -1_290, data: "2026-12-09", status: "PENDENTE" }, { valorCentavos: -500, data: "2026-12-09", status: "IGNORADA" }] };
    const r = conferenciaDiaria({ ...e, saldoBancoCentavos: 478_210 });
    expect(dif(r).map((d) => d[3])).toEqual([0, -20_000, 0, -1_790, -1_790]);
    expect(r!.comecouEm).toBe("2026-12-09");
    expect(r!.dias.find((d) => d.data === "2026-12-09")).toMatchObject({ linhasSemLancamento: { quantidade: 1, somaCentavos: -1_290 }, movimentosSemExtrato: { quantidade: 0, somaCentavos: 0 } });
    expect(r!.dias.find((d) => d.data === "2026-12-08")!.movimentosSemExtrato).toEqual({ quantidade: 1, somaCentavos: -20_000 });
    expect(r!.dias[0]).toMatchObject({ data: "2026-12-03", linhasSemLancamento: { quantidade: 0 }, movimentosSemExtrato: { quantidade: 0 } }); // conciliados não contam
    const p = provaDiferenca({ saldoInicialCentavos: e.saldoInicialCentavos, ate: e.ate, saldoBancoCentavos: 478_210, movimentos: e.movimentos, linhas: e.linhas });
    expect(r!.dias.at(-1)!.diferencaCentavos).toBe(p.diferencaCentavos);
  });

  it("sem início no arquivo começa na primeira linha; saldo inicial no meio do período começa nele", () => {
    expect(conferenciaDiaria({ ...base, inicio: null, saldoBancoCentavos: 480_000 })!.dias[0].data).toBe("2026-12-03");
    expect(conferenciaDiaria({ ...base, saldoInicialData: "2026-12-04", saldoBancoCentavos: 480_000 })!.dias.map((d) => d.data)).toEqual(["2026-12-05", "2026-12-08", "2026-12-10"]);
  });

  it("sem saldo do banco não há conferência", () => {
    expect(conferenciaDiaria({ ...base, saldoBancoCentavos: null })).toBeNull();
  });
});

