import { beforeEach, describe, expect, it, vi } from "vitest";

/** Cadastros › Rateio padrão por conta: permissão, conta do plano que vale, centros da empresa,
 * gravação no mesmo lugar que a caixinha da conta a pagar usa (padrao:<conta>). */

const m = vi.hoisted(() => ({
  prisma: {
    finPlanoConta: { findFirst: vi.fn(), findMany: vi.fn() },
    finCentroCusto: { findMany: vi.fn() },
    finRateioModelo: { upsert: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
  },
  resolveFinEntidade: vi.fn(),
  podeCadastrar: vi.fn(),
  planoDe: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/trava-gestao", () => ({ podeCadastrar: m.podeCadastrar }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: m.planoDe }));

import { getRateiosPadrao, removerRateioPadrao, salvarRateioPadrao } from "./fin-rateio-padrao";

const CTX = { entidadeId: "ent-1", userId: "u1", clinicId: "clinic-1", escritorioId: null, viaBpo: false, papel: "GESTOR" as const };
const CENTROS = [
  { id: "c1", entidadeId: "ent-1", paiId: null, nome: "Filial Centro", tipo: "FILIAL", ativo: true },
  { id: "c2", entidadeId: "ent-1", paiId: null, nome: "Filial Sul", tipo: "FILIAL", ativo: true },
  { id: "off", entidadeId: "ent-1", paiId: null, nome: "Antiga", tipo: "SETOR", ativo: false },
];
const ENTRADA = { contaId: "energia", linhas: [{ centroCustoId: "c1", bp: 7000 }, { centroCustoId: "c2", bp: 3000 }] };

beforeEach(() => {
  for (const f of [...Object.values(m.prisma.finPlanoConta), ...Object.values(m.prisma.finCentroCusto), ...Object.values(m.prisma.finRateioModelo)]) f.mockReset();
  for (const f of [m.resolveFinEntidade, m.podeCadastrar, m.planoDe, m.recordAudit]) f.mockReset();
  m.resolveFinEntidade.mockResolvedValue(CTX);
  m.podeCadastrar.mockResolvedValue(true);
  m.planoDe.mockResolvedValue("ent-1");
  m.recordAudit.mockResolvedValue(undefined);
  m.prisma.finPlanoConta.findFirst.mockResolvedValue({ id: "energia" });
  m.prisma.finCentroCusto.findMany.mockResolvedValue(CENTROS);
  m.prisma.finRateioModelo.upsert.mockResolvedValue({ id: "mod" });
  m.prisma.finRateioModelo.updateMany.mockResolvedValue({ count: 1 });
});

describe("salvarRateioPadrao", () => {
  it("grava em padrao:<conta> da empresa, em %, e registra na auditoria", async () => {
    expect(await salvarRateioPadrao(ENTRADA)).toEqual({ ok: true });
    expect(m.prisma.finPlanoConta.findFirst.mock.calls[0][0].where).toEqual({ id: "energia", entidadeId: "ent-1", aceitaLancamento: true, ativo: true });
    expect(m.prisma.finCentroCusto.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1" });
    const linhas = [
      { contaId: "energia", centroCustoId: "c1", bp: 7000, valor: null },
      { contaId: "energia", centroCustoId: "c2", bp: 3000, valor: null },
    ];
    expect(m.prisma.finRateioModelo.upsert.mock.calls[0][0]).toEqual({
      where: { entidadeId_nome: { entidadeId: "ent-1", nome: "padrao:energia" } },
      create: { entidadeId: "ent-1", nome: "padrao:energia", contaId: "energia", linhas },
      update: { linhas, ativo: true },
      select: { id: true },
    });
    expect(m.recordAudit.mock.calls[0][0]).toMatchObject({ action: "fin.rateio_padrao.save", entityId: "mod" });
  });

  it("sem permissão de cadastro: recusa sem gravar", async () => {
    m.podeCadastrar.mockResolvedValue(false);
    expect(await salvarRateioPadrao(ENTRADA)).toEqual({ ok: false, error: "O escritório do BPO cuida deste cadastro para a sua clínica." });
    expect(await removerRateioPadrao("energia")).toMatchObject({ ok: false });
    expect(m.prisma.finRateioModelo.upsert).not.toHaveBeenCalled();
    expect(m.prisma.finRateioModelo.updateMany).not.toHaveBeenCalled();
  });

  it("conta fora do plano da empresa, de grupo ou desativada: recusa", async () => {
    m.prisma.finPlanoConta.findFirst.mockResolvedValue(null);
    expect(await salvarRateioPadrao(ENTRADA)).toEqual({ ok: false, error: "Escolha uma conta ativa do plano." });
    expect(m.prisma.finRateioModelo.upsert).not.toHaveBeenCalled();
  });

  it("filial: a conta vem do plano da matriz, os centros e o rateio são da filial", async () => {
    m.planoDe.mockResolvedValue("matriz");
    expect(await salvarRateioPadrao(ENTRADA)).toEqual({ ok: true });
    expect(m.prisma.finPlanoConta.findFirst.mock.calls[0][0].where).toMatchObject({ entidadeId: "matriz" });
    expect(m.prisma.finRateioModelo.upsert.mock.calls[0][0].where).toEqual({ entidadeId_nome: { entidadeId: "ent-1", nome: "padrao:energia" } });
  });

  it("centro de outra empresa, desativado ou soma fora de 100%: recusa com a frase da regra", async () => {
    expect(await salvarRateioPadrao({ contaId: "energia", linhas: [{ centroCustoId: "de-outra", bp: 10000 }] })).toEqual({ ok: false, error: "Centro de custo não encontrado." });
    expect(await salvarRateioPadrao({ contaId: "energia", linhas: [{ centroCustoId: "off", bp: 10000 }] })).toMatchObject({ ok: false, error: expect.stringMatching(/desativado/) });
    expect(await salvarRateioPadrao({ contaId: "energia", linhas: [{ centroCustoId: "c1", bp: 5000 }] })).toMatchObject({ ok: false, error: expect.stringMatching(/100%/) });
    expect(m.prisma.finRateioModelo.upsert).not.toHaveBeenCalled();
  });
});

describe("removerRateioPadrao", () => {
  it("desativa só o padrão desta conta nesta empresa", async () => {
    expect(await removerRateioPadrao("energia")).toEqual({ ok: true });
    expect(m.prisma.finRateioModelo.updateMany.mock.calls[0][0]).toEqual({ where: { entidadeId: "ent-1", nome: "padrao:energia" }, data: { ativo: false } });
    expect(m.recordAudit.mock.calls[0][0]).toMatchObject({ action: "fin.rateio_padrao.remove" });
  });
});

describe("getRateiosPadrao", () => {
  it("lista os padrões ativos com conta e centros, marcando o que precisa de ajuste", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "energia", codigo: "4.2.04", nome: "Energia elétrica" }]);
    m.prisma.finRateioModelo.findMany.mockResolvedValue([
      { contaId: "energia", linhas: [{ contaId: "energia", centroCustoId: "c1", bp: 7000, valor: null }, { contaId: "energia", centroCustoId: "c2", bp: 3000, valor: null }] },
      { contaId: "velha", linhas: [{ contaId: "velha", centroCustoId: "off", bp: 10000, valor: null }] },
    ]);
    const r = await getRateiosPadrao();
    expect(m.prisma.finPlanoConta.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1", aceitaLancamento: true, ativo: true });
    expect(m.prisma.finRateioModelo.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "ent-1", ativo: true, nome: { startsWith: "padrao:" } });
    expect(r.podeEditar).toBe(true);
    expect(r.centros.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(r.padroes).toEqual([
      { contaId: "energia", conta: "4.2.04 · Energia elétrica", quebrado: false, linhas: [{ contaId: "energia", centroCustoId: "c1", bp: 7000, valor: null }, { contaId: "energia", centroCustoId: "c2", bp: 3000, valor: null }] },
      { contaId: "velha", conta: "Conta desativada", quebrado: true, linhas: [{ contaId: "velha", centroCustoId: "off", bp: 10000, valor: null }] },
    ]);
  });
});
