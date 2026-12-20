import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: { finMovimento: { findMany: vi.fn() }, finParcela: { findMany: vi.fn() } },
  resolve: vi.fn(),
  dre: vi.fn(),
  abertos: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/hospital-bridge", () => ({ fetchBridgeOpenItems: m.abertos }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolve }));
vi.mock("./fin-dre", () => ({ getOwnerDre: m.dre }));
vi.mock("./fin-fechamento", () => ({ getFechamentoMes: async () => ({ ok: true, fechado: false, por: null, em: null, podeFechar: false }) }));

import { getRelatorioConsultor } from "./fin-relatorio";

const ctx = { entidadeId: "ent-1", clinicId: "c1", papel: "CONTADOR_LEITURA" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-20T15:00:00Z"), toFake: ["Date"] });
  m.resolve.mockResolvedValue(ctx);
  m.prisma.finMovimento.findMany.mockResolvedValue([]);
  m.prisma.finParcela.findMany.mockResolvedValue([]);
  m.dre.mockResolvedValue({ ok: false, reason: "error" });
  m.abertos.mockResolvedValue({ ok: false, reason: "error" });
});

describe("getRelatorioConsultor", () => {
  it("a gestão da clínica não abre, mesmo com acesso à entidade", async () => {
    m.resolve.mockResolvedValue({ ...ctx, papel: "GESTOR" });
    await expect(getRelatorioConsultor("ent-1", "2026-11")).rejects.toThrow(/escritório/);
    expect(m.prisma.finMovimento.findMany).not.toHaveBeenCalled();
  });

  it("sem entidade não cai na clínica do login", async () => {
    await expect(getRelatorioConsultor("", "2026-11")).rejects.toThrow();
    expect(m.resolve).not.toHaveBeenCalled();
  });

  it("mês inválido vira o anterior; lê 6 meses da entidade; ponte fora não derruba o resto", async () => {
    const r = await getRelatorioConsultor("ent-1", "lixo");
    expect(r.mes).toBe("2026-11");
    expect(r.caixa.map((c) => c.mes)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    const where = m.prisma.finMovimento.findMany.mock.calls[0][0].where;
    expect(where.entidadeId).toBe("ent-1");
    expect([where.dataCaixa.gte, where.dataCaixa.lte].map((d: Date) => d.toISOString().slice(0, 10))).toEqual(["2026-06-01", "2026-11-30"]);
    expect(r).toMatchObject({ resultado: { ok: false, motivo: "FALHOU" }, erp: { situacao: "FALHOU" } });
  });

  it("estorno segue a conta que desfaz, e estorno de transferência fica fora do caixa", async () => {
    const parcela = { titulo: { natureza: "PAGAR" } };
    const data = new Date("2026-11-05T00:00:00Z");
    m.prisma.finMovimento.findMany.mockResolvedValue([
      { dataCaixa: data, tipo: "BAIXA", valorCentavos: BigInt(-900), parcela, estornoDe: null },
      { dataCaixa: data, tipo: "ESTORNO", valorCentavos: BigInt(400), parcela: null, estornoDe: { tipo: "BAIXA", parcela } },
      { dataCaixa: data, tipo: "ESTORNO", valorCentavos: BigInt(7_000), parcela: null, estornoDe: { tipo: "TRANSFERENCIA", parcela: null } },
    ]);
    const r = await getRelatorioConsultor("ent-1", "2026-11");
    expect(r.baixado).toEqual({ pagoCentavos: 500, recebidoCentavos: 0 });
    expect(r.caixa.at(-1)).toMatchObject({ entrouCentavos: 400, saiuCentavos: 900 });
  });

  it("cliente sem sistema: não chama a ponte e diz que não tem DRE", async () => {
    m.resolve.mockResolvedValue({ ...ctx, clinicId: null });
    const r = await getRelatorioConsultor("ent-1", "2026-11");
    expect(m.abertos).not.toHaveBeenCalled();
    expect(m.dre).not.toHaveBeenCalled();
    expect(r).toMatchObject({ resultado: { ok: false, motivo: "SEM_SISTEMA" }, erp: { situacao: "SEM_SISTEMA" } });
  });
});
