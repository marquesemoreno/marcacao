import { beforeEach, describe, expect, it, vi } from "vitest";

/** Transferência entre contas: grava os dois lados na mesma transação e estorna os dois juntos. */

const m = vi.hoisted(() => {
  const tx = {
    finContaBancaria: { findMany: vi.fn() },
    finMovimento: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    finExtratoLinha: { findFirst: vi.fn(), update: vi.fn() },
    finConciliacao: { create: vi.fn() },
  };
  return { tx, prisma: { ...tx, $transaction: vi.fn() }, resolveFinEntidade: vi.fn(), recordAudit: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { estornarTransferencia, transferir, transferirDaLinha } from "./fin-transferencia";
import { conciliar } from "./fin-conciliacao";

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

describe("transferirDaLinha", () => {
  const linha = (o = {}) => ({ id: "l1", status: "PENDENTE", data: d("2026-12-10"), valorCentavos: BigInt(-20_000), contaBancariaId: "itau", descricao: "TED MESMA TITULARIDADE", ...o });
  /** findMany: 1ª chamada = lançamentos desta linha; findFirst: 1ª = transferência aberta igual, 2ª = movimento a conciliar. */
  const armar = (l = {}, daLinha: object[] = [], aberta: object | null = null) => {
    const x = linha(l);
    m.tx.finExtratoLinha.findFirst.mockResolvedValue(x);
    m.tx.finMovimento.findMany.mockResolvedValue(daLinha);
    m.tx.finMovimento.findFirst
      .mockResolvedValueOnce(aberta)
      .mockResolvedValueOnce({ id: "m1", tipo: "TRANSFERENCIA", valorCentavos: x.valorCentavos, contaBancariaId: x.contaBancariaId, criadoPor: "u1", origem: "EXTRATO", transferenciaParId: null, parcela: null, estorno: null, conciliacoes: [] });
  };
  const criados = () => m.tx.finMovimento.create.mock.calls.map((c) => c[0].data);

  it("saída: sai da conta do extrato, entra na outra e a linha fica conciliada", async () => {
    armar();
    expect(await transferirDaLinha("l1", "cx", "e1")).toEqual({ ok: true });
    expect(m.prisma.$transaction).toHaveBeenCalledTimes(1);
    const [banco, outra] = criados();
    expect(banco).toMatchObject({ contaBancariaId: "itau", tipo: "TRANSFERENCIA", valorCentavos: BigInt(-20_000), dataCaixa: d("2026-12-10"), origem: "EXTRATO", origemId: "l1", descricao: "Para cx: TED MESMA TITULARIDADE" });
    expect(outra).toMatchObject({ contaBancariaId: "cx", tipo: "TRANSFERENCIA", valorCentavos: BigInt(20_000), dataCaixa: d("2026-12-10"), origem: "CONECTA", transferenciaParId: "m1", descricao: "De itau: TED MESMA TITULARIDADE" });
    expect(m.tx.finConciliacao.create.mock.calls[0][0].data).toMatchObject({ extratoLinhaId: "l1", movimentoId: "m1", regra: "MANUAL" });
    expect(m.tx.finExtratoLinha.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { status: "CONCILIADA" } });
  });

  it("entrada: o dinheiro veio da outra conta", async () => {
    armar({ valorCentavos: BigInt(20_000) });
    expect(await transferirDaLinha("l1", "cx", "e1")).toEqual({ ok: true });
    const [banco, outra] = criados();
    expect(banco).toMatchObject({ contaBancariaId: "itau", valorCentavos: BigInt(20_000), descricao: "De cx: TED MESMA TITULARIDADE" });
    expect(outra).toMatchObject({ contaBancariaId: "cx", valorCentavos: BigInt(-20_000), descricao: "Para itau: TED MESMA TITULARIDADE" });
  });

  it("linha desfeita e estornada antes pode ser lançada de novo, com outra chave", async () => {
    armar({}, [{ estorno: { id: "x" } }]);
    expect(await transferirDaLinha("l1", "cx", "e1")).toEqual({ ok: true });
    expect(criados()[0].origemId).toBe("l1:2");
  });

  it.each([
    ["linha já conciliada", { status: "CONCILIADA" }, [], null, /já foi tratada/],
    ["linha ignorada", { status: "IGNORADA" }, [], null, /já foi tratada/],
    ["linha com lançamento vivo (conciliação desfeita)", {}, [{ estorno: null }], null, /já tem um lançamento/],
    ["o outro lado já lançado nesta conta (contaria duas vezes)", {}, [], { id: "par" }, /mesmo valor já lançada/],
  ])("recusa: %s", async (_n, l, daLinha, aberta, msg) => {
    armar(l, daLinha, aberta);
    expect(await transferirDaLinha("l1", "cx", "e1")).toMatchObject({ ok: false, error: expect.stringMatching(msg) });
    expect(m.tx.finMovimento.create).not.toHaveBeenCalled();
  });

  it("a busca da transferência igual olha esta conta, o valor com sinal e 3 dias para cada lado", async () => {
    armar();
    await transferirDaLinha("l1", "cx", "e1");
    expect(m.tx.finMovimento.findFirst.mock.calls[0][0].where).toMatchObject({
      entidadeId: "e1",
      contaBancariaId: "itau",
      tipo: "TRANSFERENCIA",
      valorCentavos: BigInt(-20_000),
      dataCaixa: { gte: d("2026-12-07"), lte: d("2026-12-13") },
      estorno: { is: null },
      conciliacoes: { none: { desfeitaEm: null } },
    });
  });

  it("linha de outra empresa e conta de outra empresa são recusadas", async () => {
    m.tx.finExtratoLinha.findFirst.mockResolvedValue(null);
    expect(await transferirDaLinha("l1", "cx", "e1")).toEqual({ ok: false, error: "Linha do extrato não encontrada." });
    expect(m.tx.finExtratoLinha.findFirst.mock.calls[0][0].where).toEqual({ id: "l1", entidadeId: "e1" });
    armar();
    m.tx.finContaBancaria.findMany.mockResolvedValue([conta("itau")]);
    expect(await transferirDaLinha("l1", "cx", "e1")).toEqual({ ok: false, error: "Conta bancária não encontrada." });
    expect(m.tx.finMovimento.create).not.toHaveBeenCalled();
  });

  it("gestor com escritório não lança", async () => {
    m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", clinicId: "c1", userId: "u1", papel: "GESTOR", escritorioId: "x1" });
    expect(await transferirDaLinha("l1", "cx", "e1")).toMatchObject({ ok: false });
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });
});

/** Quem lançou não concilia — menos o outro lado de uma transferência que nasceu do extrato. */
describe("conciliar o outro lado da transferência (com escritório)", () => {
  const tentar = async (origemDoPar: string | null) => {
    m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", clinicId: "c1", userId: "u1", papel: "ANALISTA", escritorioId: "x1" });
    m.tx.finExtratoLinha.findFirst.mockResolvedValue({ id: "l2", status: "PENDENTE", valorCentavos: BigInt(20_000), contaBancariaId: "cx" });
    m.tx.finMovimento.findFirst
      .mockResolvedValueOnce({ id: "m2", tipo: "TRANSFERENCIA", valorCentavos: BigInt(20_000), contaBancariaId: "cx", criadoPor: "u1", origem: "CONECTA", transferenciaParId: origemDoPar ? "m1" : null, parcela: null, estorno: null, conciliacoes: [] })
      .mockResolvedValueOnce(origemDoPar ? { origem: origemDoPar } : null);
    return conciliar([{ linhaId: "l2", tipo: "MOVIMENTO", alvoId: "m2" }], "e1");
  };

  it("par nascido do extrato: a mesma pessoa concilia", async () => {
    expect(await tentar("EXTRATO")).toEqual({ ok: true, feitos: 1, erros: [] });
    expect(m.tx.finConciliacao.create.mock.calls[0][0].data).toMatchObject({ movimentoId: "m2", preparadoPor: null, revisadoPor: "u1" });
  });

  it.each([["digitada à mão", "CONECTA"], ["lado que aponta o par não existe", null]])("%s: segue a regra", async (_n, origem) => {
    expect(await tentar(origem)).toEqual({ ok: true, feitos: 0, erros: ["Quem lançou o pagamento não concilia: peça a outra pessoa."] });
    expect(m.tx.finConciliacao.create).not.toHaveBeenCalled();
  });
});
