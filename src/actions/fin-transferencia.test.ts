import { beforeEach, describe, expect, it, vi } from "vitest";

/** Transferência entre contas: grava os dois lados na mesma transação e estorna os dois juntos. */

const m = vi.hoisted(() => {
  const tx = {
    finContaBancaria: { findMany: vi.fn() },
    finMovimento: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
  };
  return { tx, prisma: { ...tx, $transaction: vi.fn() }, resolveFinEntidade: vi.fn(), recordAudit: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { estornarTransferencia, transferir } from "./fin-transferencia";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const conta = (id: string, o = {}) => ({ id, apelido: id, tipo: "CORRENTE", ativo: true, saldoInicialData: d("2026-12-01"), ...o });
const pedido = { deContaId: "itau", paraContaId: "cx", valorCentavos: 20_000, data: "2026-12-10", observacao: "troco" };
const lado = (id: string, o = {}) => ({ id, contaBancariaId: id, dataCaixa: d("2026-12-10"), valorCentavos: BigInt(-20_000), estorno: null, conciliacoes: [], ...o });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-20T15:00:00Z"));
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", clinicId: "c1", userId: "u1", papel: "GESTOR", escritorioId: null });
  m.prisma.$transaction.mockImplementation((f: (tx: typeof m.tx) => unknown) => f(m.tx));
  m.tx.finContaBancaria.findMany.mockResolvedValue([conta("itau"), conta("cx")]);
  m.tx.finMovimento.create.mockResolvedValueOnce({ id: "m1" }).mockResolvedValueOnce({ id: "m2" });
  m.recordAudit.mockResolvedValue(undefined);
});

describe("transferir", () => {
  it("grava saída e entrada ligadas, na mesma transação", async () => {
    expect(await transferir(pedido, "e1")).toEqual({ ok: true });
    expect(m.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(m.tx.finContaBancaria.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "e1", id: { in: ["itau", "cx"] } });
    const [a, b] = m.tx.finMovimento.create.mock.calls.map((c) => c[0].data);
    expect(a).toMatchObject({ entidadeId: "e1", contaBancariaId: "itau", tipo: "TRANSFERENCIA", valorCentavos: BigInt(-20_000), dataCaixa: d("2026-12-10"), criadoPor: "u1" });
    expect(b).toMatchObject({ entidadeId: "e1", contaBancariaId: "cx", tipo: "TRANSFERENCIA", valorCentavos: BigInt(20_000), transferenciaParId: "m1" });
    expect(a.descricao).toBe("Para cx: troco");
    expect(b.descricao).toBe("De itau: troco");
  });

  it("recusa da regra não grava nada", async () => {
    m.tx.finContaBancaria.findMany.mockResolvedValue([conta("itau")]);
    expect(await transferir(pedido, "e1")).toMatchObject({ ok: false });
    expect(m.tx.finMovimento.create).not.toHaveBeenCalled();
  });

  it("segundo lado recusado pelo banco devolve o motivo (a transação desfaz o primeiro)", async () => {
    m.tx.finMovimento.create.mockReset();
    m.tx.finMovimento.create.mockResolvedValueOnce({ id: "m1" }).mockRejectedValueOnce(new Error("x BLOQUEIO|A conta está com o saldo bloqueado até 15/12/2026.| y"));
    expect(await transferir(pedido, "e1")).toEqual({ ok: false, error: "A conta está com o saldo bloqueado até 15/12/2026." });
    expect(m.recordAudit).not.toHaveBeenCalled();
  });

  it("gestor com escritório não transfere", async () => {
    m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", clinicId: "c1", userId: "u1", papel: "GESTOR", escritorioId: "x1" });
    expect(await transferir(pedido, "e1")).toEqual({ ok: false, error: "Seu papel não permite esta ação." });
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("estornarTransferencia", () => {
  const armar = (saida = {}, entrada = {}) => {
    m.tx.finMovimento.findFirst.mockResolvedValue({ ...lado("m2", { valorCentavos: BigInt(20_000), ...entrada }), transferenciaParId: "m1" });
    m.tx.finMovimento.findMany.mockResolvedValue([lado("m1", saida)]);
  };

  it("estorna os dois lados, na data original e com o sinal trocado", async () => {
    armar();
    expect(await estornarTransferencia("m2", "valor errado", "e1")).toEqual({ ok: true });
    expect(m.tx.finMovimento.findFirst.mock.calls[0][0].where).toMatchObject({ id: "m2", entidadeId: "e1", tipo: "TRANSFERENCIA", conta: { tipo: { not: "ESPERA" } } });
    const dados = m.tx.finMovimento.create.mock.calls.map((c) => c[0].data);
    expect(dados).toHaveLength(2);
    expect(dados).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tipo: "ESTORNO", estornoDeId: "m1", valorCentavos: BigInt(20_000), dataCaixa: d("2026-12-10"), descricao: "Estorno: valor errado" }),
        expect.objectContaining({ tipo: "ESTORNO", estornoDeId: "m2", valorCentavos: BigInt(-20_000) }),
      ]),
    );
  });

  it.each([
    ["saída conciliada", { conciliacoes: [{ id: "k" }] }, {}, /desfaça a conciliação/],
    ["entrada conciliada", {}, { conciliacoes: [{ id: "k" }] }, /desfaça a conciliação/],
    ["já estornada", {}, { estorno: { id: "z" } }, /já foi estornada/],
  ])("recusa: %s", async (_n, saida, entrada, msg) => {
    armar(saida, entrada);
    const r = await estornarTransferencia("m2", "motivo", "e1");
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(msg) });
    expect(m.tx.finMovimento.create).not.toHaveBeenCalled();
  });

  it("exige motivo e recusa quando falta o outro lado", async () => {
    expect(await estornarTransferencia("m2", "  ", "e1")).toEqual({ ok: false, error: "Diga o motivo do estorno." });
    armar();
    m.tx.finMovimento.findMany.mockResolvedValue([]);
    expect(await estornarTransferencia("m2", "motivo", "e1")).toEqual({ ok: false, error: "Transferência não encontrada." });
  });
});
