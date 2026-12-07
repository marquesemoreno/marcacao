import { beforeEach, describe, expect, it, vi } from "vitest";

/** Pagamentos de contas a pagar que entram na DRE do mês do pagamento (2a). */
const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { finMovimento: { findMany: m.findMany } } }));

import { pagamentosPorMes } from "./dre-pagamentos-server";

const mov = (data: string, juros: number, multa = 0, desconto = 0, natureza = "PAGAR") => ({ dataCaixa: new Date(`${data}T00:00:00Z`), jurosCentavos: BigInt(juros), multaCentavos: BigInt(multa), descontoCentavos: BigInt(desconto), parcela: { titulo: { natureza } } });

beforeEach(() => m.findMany.mockReset());

describe("pagamentosPorMes", () => {
  it("só baixas não estornadas de contas a pagar da empresa, entre o 1º e o último dia dos meses", async () => {
    m.findMany.mockResolvedValue([]);
    await pagamentosPorMes("ent-1", ["2026-11", "2026-12"]);
    expect(m.findMany.mock.calls[0][0].where).toEqual({
      entidadeId: "ent-1",
      tipo: "BAIXA",
      estorno: { is: null },
      parcela: { titulo: { natureza: { in: ["PAGAR", "RECEBER"] } } },
      dataCaixa: { gte: new Date("2026-11-01T00:00:00Z"), lte: new Date("2026-12-31T00:00:00Z") },
    });
  });

  it("separa por mês do pagamento e monta as linhas da DRE", async () => {
    m.findMany.mockResolvedValue([mov("2026-11-30", 1000, 200), mov("2026-12-01", 0, 0, 500), mov("2026-12-15", 300)]);
    const r = await pagamentosPorMes("ent-1", ["2026-11", "2026-12"]);
    expect(r.get("2026-11")!.linhas).toEqual([{ contaId: "conecta-baixa:5.1", contaNome: "Juros e multas pagos", tipo: "P", centavos: 1200 }]);
    expect(r.get("2026-12")!.linhas.map((l) => [l.contaId, l.centavos])).toEqual([
      ["conecta-baixa:5.1", 300],
      ["conecta-baixa:5.6:r", 500],
    ]);
  });
});

describe("pagamentosPorMes · recebimentos (2e-2)", () => {
  it("leva a natureza da conta para separar juros recebidos de juros pagos", async () => {
    m.findMany.mockResolvedValue([mov("2026-12-10", 400, 0, 0, "RECEBER")]);
    const r = await pagamentosPorMes("ent-1", ["2026-12"]);
    expect(m.findMany.mock.calls[0][0].select).toMatchObject({ parcela: { select: { titulo: { select: { natureza: true } } } } });
    expect(r.get("2026-12")!.linhas).toEqual([{ contaId: "conecta-receb:5.6:r", contaNome: "Juros e multas recebidos", tipo: "R", centavos: 400 }]);
  });
});
