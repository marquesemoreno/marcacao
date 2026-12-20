import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    finBem: { findMany: vi.fn() },
    finBalancoItem: { findMany: vi.fn() },
    finContaBancaria: { findMany: vi.fn() },
    finMovimento: { groupBy: vi.fn() },
    finTitulo: { groupBy: vi.fn() },
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/hospital-bridge", () => ({ fetchBridgeOpenItems: vi.fn() }));
vi.mock("@/lib/fin/trava-gestao", () => ({ podeCadastrar: () => true }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: async () => ({ entidadeId: "ent-1", clinicId: null, papel: "GESTOR" }) }));

import { getBalanco } from "./fin-balanco";

beforeEach(() => {
  vi.resetAllMocks();
  for (const t of [m.prisma.finBem.findMany, m.prisma.finBalancoItem.findMany, m.prisma.finTitulo.groupBy]) t.mockResolvedValue([]);
  m.prisma.finContaBancaria.findMany.mockResolvedValue([
    { id: "itau", tipo: "CORRENTE", apelido: "Itaú", saldoInicialCentavos: BigInt(1000), saldoInicialData: new Date("2026-06-01T00:00:00Z") },
    { id: "caixa", tipo: "CAIXA_FISICO", apelido: "Caixa", saldoInicialCentavos: BigInt(50), saldoInicialData: new Date("2026-09-01T00:00:00Z") },
  ]);
  m.prisma.finMovimento.groupBy.mockResolvedValue([{ contaBancariaId: "itau", _sum: { valorCentavos: BigInt(-300) } }]);
});

describe("getBalanco", () => {
  it("o saldo de cada conta só soma movimento a partir da data do saldo inicial dela", async () => {
    const r = await getBalanco();
    const where = m.prisma.finMovimento.groupBy.mock.calls[0][0].where;
    expect(where.entidadeId).toBe("ent-1");
    expect(where.OR.map((o: { contaBancariaId: string; dataCaixa: { gte: Date } }) => [o.contaBancariaId, o.dataCaixa.gte.toISOString().slice(0, 10)])).toEqual([
      ["itau", "2026-06-01"],
      ["caixa", "2026-09-01"],
    ]);
    expect(JSON.stringify(r)).toContain('"centavos":750');
  });
});
