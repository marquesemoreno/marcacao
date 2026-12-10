import { beforeEach, describe, expect, it, vi } from "vitest";

/** Fechar/reabrir o mês: confere a regra com o que está no banco e grava fechamento + histórico. */

const m = vi.hoisted(() => ({
  prisma: {
    finFechamentoMensal: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    finExtratoLinha: { count: vi.fn() },
    finContaBancaria: { findFirst: vi.fn() },
    finMovimento: { findMany: vi.fn() },
    finEvento: { create: vi.fn() },
    finTarefa: { count: vi.fn() },
    user: { findUnique: vi.fn() },
  },
  resolveFinEntidade: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { fecharMes, getFechamentoMes, reabrirMes } from "./fin-fechamento";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-12T15:00:00Z"));
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", clinicId: "c1", userId: "u1", papel: "SOCIO", escritorioId: "x1" });
  m.prisma.finFechamentoMensal.findMany.mockResolvedValue([{ competencia: "2026-11" }]);
  m.prisma.finExtratoLinha.count.mockResolvedValue(0);
  m.prisma.finContaBancaria.findFirst.mockResolvedValue({ id: "esp" });
  m.prisma.finMovimento.findMany.mockResolvedValue([
    // pendência de dezembro e outra de janeiro (não conta para fechar dezembro)
    { id: "p1", tipo: "TRANSFERENCIA", valorCentavos: BigInt(500), origemId: null, dataCaixa: d("2026-12-20"), descricao: "x", estorno: null },
    { id: "p2", tipo: "TRANSFERENCIA", valorCentavos: BigInt(700), origemId: null, dataCaixa: d("2027-01-05"), descricao: "y", estorno: null },
  ]);
  m.prisma.finFechamentoMensal.upsert.mockResolvedValue({ id: "f1" });
  m.prisma.finFechamentoMensal.update.mockResolvedValue({ id: "f1" });
  m.recordAudit.mockResolvedValue(undefined);
  m.prisma.finTarefa.count.mockResolvedValue(0);
});

describe("fecharMes", () => {
  it("conta só as pendências do mês e recusa", async () => {
    expect(await fecharMes("2026-12", "e1")).toEqual({ ok: false, error: "Há 1 valor de 12/2026 em Banco a identificar." });
    expect(m.prisma.finExtratoLinha.count.mock.calls[0][0].where).toEqual({
      entidadeId: "e1",
      data: { gte: d("2026-12-01"), lte: d("2026-12-31") },
      status: { in: ["PENDENTE", "SUGERIDA"] },
      conta: { tipo: { not: "ESPERA" } },
    });
    expect(m.prisma.finFechamentoMensal.upsert).not.toHaveBeenCalled();
  });

  it("sem pendência: grava FECHADO, o histórico e a auditoria", async () => {
    m.prisma.finMovimento.findMany.mockResolvedValue([]);
    expect(await fecharMes("2026-12", "e1")).toEqual({ ok: true });
    expect(m.prisma.finFechamentoMensal.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "e1", status: "FECHADO" });
    const up = m.prisma.finFechamentoMensal.upsert.mock.calls[0][0];
    expect(up.where).toEqual({ entidadeId_competencia: { entidadeId: "e1", competencia: "2026-12" } });
    expect(up.create).toMatchObject({ entidadeId: "e1", competencia: "2026-12", status: "FECHADO", fechadoPor: "u1" });
    expect(up.update).toMatchObject({ status: "FECHADO", fechadoPor: "u1" });
    expect(m.prisma.finEvento.create.mock.calls[0][0].data).toMatchObject({ entidadeId: "e1", alvo: "FECHAMENTO", alvoId: "f1", evento: "fechar_mes", para: "2026-12", papel: "SOCIO", userId: "u1" });
    expect(m.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "fin.mes.fechar", entityId: "f1" }));
  });

  it("analista não fecha", async () => {
    m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", userId: "u2", papel: "ANALISTA", escritorioId: "x1" });
    expect(await fecharMes("2026-12", "e1")).toEqual({ ok: false, error: "Seu papel não fecha o mês: peça ao sócio do escritório." });
  });
});

describe("fecharMes · roteiro", () => {
  it("fecha mesmo com tarefa do roteiro em aberto, mas avisa", async () => {
    m.prisma.finMovimento.findMany.mockResolvedValue([]);
    m.prisma.finTarefa.count.mockResolvedValue(2);
    expect(await fecharMes("2026-12", "e1")).toEqual({ ok: true, aviso: "Ficaram 2 tarefas do roteiro de fechamento de 12/2026 em aberto." });
    expect(m.prisma.finTarefa.count.mock.calls[0][0].where).toEqual({ entidadeId: "e1", mesRef: "2026-12", chave: { not: null }, concluidaEm: null });
    expect(m.prisma.finFechamentoMensal.upsert).toHaveBeenCalled();
  });
  it("uma tarefa só: singular", async () => {
    m.prisma.finMovimento.findMany.mockResolvedValue([]);
    m.prisma.finTarefa.count.mockResolvedValue(1);
    expect(await fecharMes("2026-12", "e1")).toEqual({ ok: true, aviso: "Ficou 1 tarefa do roteiro de fechamento de 12/2026 em aberto." });
  });
});

describe("reabrirMes", () => {
  it("o último fechado, com motivo: vira REABERTO e entra no histórico", async () => {
    expect(await reabrirMes("2026-11", "  Nota da Coelba atrasada ", "e1")).toEqual({ ok: true });
    expect(m.prisma.finFechamentoMensal.update.mock.calls[0][0]).toMatchObject({
      where: { entidadeId_competencia: { entidadeId: "e1", competencia: "2026-11" } },
      data: { status: "REABERTO", reabertoPor: "u1", reabertoMotivo: "Nota da Coelba atrasada" },
    });
    expect(m.prisma.finEvento.create.mock.calls[0][0].data).toMatchObject({ evento: "reabrir_mes", de: "2026-11", motivo: "Nota da Coelba atrasada" });
  });
  it("sem motivo, recusa sem gravar", async () => {
    expect(await reabrirMes("2026-11", "", "e1")).toEqual({ ok: false, error: "Diga por que reabrir (pelo menos 5 letras)." });
    expect(m.prisma.finFechamentoMensal.update).not.toHaveBeenCalled();
  });
});

describe("getFechamentoMes", () => {
  it("diz se o mês está fechado, por quem, e se este papel fecha", async () => {
    m.prisma.finFechamentoMensal.findUnique.mockResolvedValue({ status: "FECHADO", fechadoPor: "u9", fechadoEm: new Date("2026-12-05T13:00:00Z"), reabertoMotivo: null });
    m.prisma.user.findUnique.mockResolvedValue({ name: "Ana" });
    expect(await getFechamentoMes("2026-11", "e1")).toEqual({ ok: true, fechado: true, por: "Ana", em: "2026-12-05T13:00:00.000Z", podeFechar: true });
    m.prisma.finFechamentoMensal.findUnique.mockResolvedValue({ status: "REABERTO", fechadoPor: "u9", fechadoEm: new Date("2026-12-05T13:00:00Z"), reabertoMotivo: "Nota atrasada" });
    expect(await getFechamentoMes("2026-11", "e1")).toEqual({ ok: true, fechado: false, por: null, em: null, podeFechar: true });
    m.prisma.finFechamentoMensal.findUnique.mockResolvedValue(null);
    expect(await getFechamentoMes("2026-12", "e1")).toEqual({ ok: true, fechado: false, por: null, em: null, podeFechar: true });
  });
});
