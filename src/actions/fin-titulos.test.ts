import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/** Leitura de Contas a pagar: a lista de contas do plano para o rateio. */

const m = vi.hoisted(() => {
  const vazio = () => ({ findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null) });
  return {
    prisma: {
      finPlanoConta: vazio(),
      finCentroCusto: vazio(),
      finContraparte: { ...vazio(), findFirst: vi.fn() },
      finRateioModelo: vazio(),
      finAlcada: vazio(),
      finTitulo: { ...vazio(), findFirst: vi.fn() },
      finMapeamentoConta: vazio(),
      finContaBancaria: { ...vazio(), findFirst: vi.fn() },
      finMovimento: { ...vazio(), count: vi.fn().mockResolvedValue(0) },
      finFechamentoMensal: vazio(),
      finTituloApropriacao: vazio(),
      finCobranca: vazio(),
      finEntidade: vazio(),
    },
    resolveFinEntidade: vi.fn(),
    planoDe: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/second-factor", () => ({ consumeSecondFactor: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ getSupabaseServerClient: vi.fn(), WHATSAPP_MEDIA_BUCKET: "b" }));
vi.mock("@/actions/fin-conciliacao", () => ({ registrarBaixas: vi.fn() }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: m.planoDe }));

import { acaoTitulo, getContasPagar, lancarJaPago, salvarTitulo } from "./fin-titulos";

beforeEach(() => {
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "filial", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" });
  m.planoDe.mockResolvedValue("matriz");
});

describe("getContasPagar · contas do plano", () => {
  it("filial lança no plano da matriz, com o que a tela precisa para sugerir a conta", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", entidadeId: "matriz", codigo: "4.2.05", nome: "Água e esgoto", grupoDre: "DESPESA_OCUPACAO", palavrasChave: ["agua", "embasa"] }]);
    const r = await getContasPagar();
    expect(m.prisma.finPlanoConta.findMany.mock.calls[0][0].where).toEqual({ aceitaLancamento: true, ativo: true, entidadeId: "matriz" });
    expect(r).toMatchObject({ ok: true, contas: [{ id: "a", codigo: "4.2.05", nome: "Água e esgoto", grupoDre: "DESPESA_OCUPACAO", palavrasChave: ["agua", "embasa"], aceitaLancamento: true }] });
  });
});

describe("getContasPagar · padrões do contato (1f)", () => {
  it("leva conta e centro padrão do contato; padrão com centro desativado vai quebrado e vazio", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", codigo: "6.1", nome: "Pró-labore", grupoDre: "DESPESA_PESSOAL", palavrasChave: [] }]);
    m.prisma.finCentroCusto.findMany.mockResolvedValue([
      { id: "k1", entidadeId: "filial", paiId: null, nome: "Adm", tipo: "ADMINISTRATIVO", ativo: true },
      { id: "k2", entidadeId: "filial", paiId: null, nome: "Velho", tipo: "ADMINISTRATIVO", ativo: false },
    ]);
    m.prisma.finContraparte.findMany.mockResolvedValue([
      { id: "ana", nome: "Dra. Ana", tipo: "SOCIO", contaPadraoId: "a", centroPadraoId: "k1", formaPadrao: "PIX" },
      { id: "joao", nome: "João", tipo: "FUNCIONARIO", contaPadraoId: "a", centroPadraoId: "k2" },
    ]);
    const r = await getContasPagar();
    expect(r).toMatchObject({
      contrapartes: [
        { id: "ana", nome: "Dra. Ana", tipo: "Sócio", padrao: { contaId: "a", centroId: "k1", quebrado: false }, formaPadrao: "PIX" },
        { id: "joao", nome: "João", tipo: "Funcionário", padrao: { contaId: null, centroId: null, quebrado: true } },
      ],
    });
  });
});

const tx = {
  finTitulo: { create: vi.fn(), updateMany: vi.fn() },
  finEvento: { create: vi.fn() },
  finTituloRateio: { create: vi.fn(), deleteMany: vi.fn() },
  finTituloApropriacao: { createMany: vi.fn() },
  finParcela: { create: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
};
const INPUT = {
  descricao: "Material da farmácia",
  contraparteId: null,
  documentoNumero: null,
  dataEmissao: "2026-12-07",
  vencimento: "2026-12-10",
  forma: "PIX",
  linhaDigitavel: null,
  valorCentavos: 18000,
  competenciaInicio: "2026-12",
  meses: 1,
  linhas: [{ contaId: "a", centroCustoId: null, bp: 10000, valor: null }],
};
function prepararSalvar() {
  for (const t of Object.values(tx)) for (const f of Object.values(t)) f.mockReset();
  tx.finTitulo.create.mockResolvedValue({ id: "t1" });
  tx.finTituloRateio.create.mockResolvedValue({ id: "r1" });
  Object.assign(m.prisma, { $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) });
  m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a" }]);
  m.prisma.finContraparte.findFirst.mockReset();
}

describe("reembolsável (2c)", () => {
  beforeEach(prepararSalvar);

  it("paga por sócio ou funcionário ativo desta empresa: confere e grava no título", async () => {
    m.prisma.finContraparte.findFirst.mockResolvedValue({ id: "ana" });
    expect(await salvarTitulo({ ...INPUT, reembolsoContraparteId: "ana" })).toEqual({ ok: true, id: "t1" });
    expect(m.prisma.finContraparte.findFirst.mock.calls[0][0].where).toEqual({ id: "ana", entidadeId: "filial", tipo: { in: ["SOCIO", "FUNCIONARIO"] }, ativo: true });
    expect(tx.finTitulo.create.mock.calls[0][0].data).toMatchObject({ reembolsoContraparteId: "ana" });
  });

  it("outro tipo, desativado ou de outra empresa: recusa sem gravar", async () => {
    m.prisma.finContraparte.findFirst.mockResolvedValue(null);
    expect(await salvarTitulo({ ...INPUT, reembolsoContraparteId: "fornecedor" })).toEqual({ ok: false, error: "Reembolso: escolha um sócio ou funcionário ativo desta empresa." });
    expect(tx.finTitulo.create).not.toHaveBeenCalled();
  });

  it("sem reembolso: não consulta e grava vazio", async () => {
    expect(await salvarTitulo(INPUT)).toEqual({ ok: true, id: "t1" });
    expect(m.prisma.finContraparte.findFirst).not.toHaveBeenCalled();
    expect(tx.finTitulo.create.mock.calls[0][0].data).toMatchObject({ reembolsoContraparteId: null });
  });

  it("a tela recebe quem pode ser reembolsado e o nome na conta", async () => {
    m.prisma.finContraparte.findMany.mockResolvedValue([
      { id: "ana", nome: "Dra. Ana", tipo: "SOCIO", contaPadraoId: null, centroPadraoId: null, formaPadrao: null },
      { id: "far", nome: "Farmácia", tipo: "FORNECEDOR", contaPadraoId: null, centroPadraoId: null, formaPadrao: null },
    ]);
    m.prisma.finTitulo.findMany.mockResolvedValue([
      { id: "t1", descricao: "Material", contraparteId: "far", contraparte: { nome: "Farmácia" }, reembolsoContraparteId: "ana", reembolso: { nome: "Dra. Ana" }, documentoNumero: null, dataEmissao: new Date("2026-12-07T00:00:00Z"), dataCompetencia: new Date("2026-12-01T00:00:00Z"), apropriacaoMeses: 1, valorCentavos: BigInt(18000), etapa: "RASCUNHO", origem: "CONECTA", origemId: null, parcelas: [], rateios: [] },
    ]);
    const r = await getContasPagar();
    expect(r).toMatchObject({ reembolsaveis: [{ id: "ana", nome: "Dra. Ana" }], titulos: [{ id: "t1", reembolsoContraparteId: "ana", reembolso: "Dra. Ana" }] });
    expect(m.prisma.finTitulo.findMany.mock.calls[0][0].include).toMatchObject({ reembolso: { select: { nome: true } } });
  });
});

describe("cartão de crédito (2d)", () => {
  beforeEach(() => {
    prepararSalvar();
    m.prisma.finContaBancaria.findFirst.mockReset();
  });
  const CARTAO = { id: "cc", cartaoFechamentoDia: 5, cartaoVencimentoDia: 12 };

  it("compra no cartão: confere o cartão e a parcela vence com a fatura, na forma cartão", async () => {
    m.prisma.finContaBancaria.findFirst.mockResolvedValue(CARTAO);
    expect(await salvarTitulo({ ...INPUT, cartaoId: "cc" })).toEqual({ ok: true, id: "t1" });
    expect(m.prisma.finContaBancaria.findFirst.mock.calls[0][0].where).toEqual({ id: "cc", entidadeId: "filial", tipo: "CARTAO_CREDITO", ativo: true });
    expect(tx.finParcela.create.mock.calls[0][0].data).toMatchObject({ cartaoId: "cc", forma: "CARTAO_CREDITO", vencimento: new Date("2027-01-12T00:00:00Z") });
  });

  it("cartão de outra empresa, desativado ou sem os dias: recusa sem gravar", async () => {
    m.prisma.finContaBancaria.findFirst.mockResolvedValue(null);
    const erro = { ok: false, error: "Cartão: escolha um cartão de crédito ativo desta empresa, com dia de fechamento e de vencimento." };
    expect(await salvarTitulo({ ...INPUT, cartaoId: "x" })).toEqual(erro);
    m.prisma.finContaBancaria.findFirst.mockResolvedValue({ ...CARTAO, cartaoVencimentoDia: null });
    expect(await salvarTitulo({ ...INPUT, cartaoId: "cc" })).toEqual(erro);
    expect(tx.finTitulo.create).not.toHaveBeenCalled();
  });

  it("repetição no cartão: cada cópia vence na fatura da sua compra", async () => {
    m.prisma.finContaBancaria.findFirst.mockResolvedValue(CARTAO);
    tx.finTitulo.create.mockResolvedValueOnce({ id: "t1" }).mockResolvedValueOnce({ id: "t2" });
    expect(await salvarTitulo({ ...INPUT, cartaoId: "cc", repetirAte: "2027-02" })).toEqual({ ok: true, id: "t1" });
    expect(tx.finParcela.create.mock.calls.map((c) => c[0].data.vencimento)).toEqual([new Date("2027-01-12T00:00:00Z"), new Date("2027-02-12T00:00:00Z")]);
  });

  it("sem cartão: não consulta e a parcela fica sem cartão", async () => {
    expect(await salvarTitulo(INPUT)).toEqual({ ok: true, id: "t1" });
    expect(m.prisma.finContaBancaria.findFirst).not.toHaveBeenCalled();
    expect(tx.finParcela.create.mock.calls[0][0].data).toMatchObject({ cartaoId: null, forma: "PIX", vencimento: new Date("2026-12-10T00:00:00Z") });
  });

  it("compra no cartão não se lança já paga", async () => {
    expect(await lancarJaPago({ ...INPUT, cartaoId: "cc" }, { data: "2026-12-07", contaBancariaId: "b1", pagoCentavos: 18000 })).toEqual({ ok: false, error: "Compra no cartão é paga pela fatura." });
    expect(tx.finTitulo.create).not.toHaveBeenCalled();
  });

  it("a tela recebe os cartões e o cartão de cada conta", async () => {
    m.prisma.finContaBancaria.findMany.mockImplementation(async (a: { where: { tipo?: unknown } }) =>
      a.where.tipo === "CARTAO_CREDITO" ? [{ id: "cc", apelido: "Visa", ativo: true, cartaoFechamentoDia: 5, cartaoVencimentoDia: 12, cartaoContaPagamentoId: "b1" }] : [],
    );
    m.prisma.finTitulo.findMany.mockResolvedValue([
      { id: "t1", descricao: "Assinatura", contraparteId: null, contraparte: null, reembolsoContraparteId: null, reembolso: null, documentoNumero: null, dataEmissao: new Date("2026-12-07T00:00:00Z"), dataCompetencia: new Date("2026-12-01T00:00:00Z"), apropriacaoMeses: 1, valorCentavos: BigInt(5000), etapa: "RASCUNHO", origem: "CONECTA", origemId: null, parcelas: [{ id: "p1", vencimento: new Date("2027-01-12T00:00:00Z"), forma: "CARTAO_CREDITO", linhaDigitavel: null, valorCentavos: BigInt(5000), cartaoId: "cc" }], rateios: [] },
    ]);
    const r = await getContasPagar();
    expect(r).toMatchObject({ cartoes: [{ id: "cc", apelido: "Visa", ativo: true, fechamentoDia: 5, vencimentoDia: 12, contaPagamentoId: "b1" }], titulos: [{ id: "t1", cartaoId: "cc" }] });
    expect(m.prisma.finTitulo.findMany.mock.calls[0][0].include.parcelas.select).toMatchObject({ cartaoId: true });
    m.prisma.finContaBancaria.findMany.mockReset().mockResolvedValue([]);
  });
});

describe("contas a receber próprias (2e-1)", () => {
  const RECEITA = { id: "a", codigo: "1.7", grupoDre: "RECEITA_BRUTA" };
  const REC = { ...INPUT, natureza: "RECEBER" as const, descricao: "Aluguel de sala" };
  beforeEach(() => {
    prepararSalvar();
    m.prisma.finPlanoConta.findMany.mockResolvedValue([RECEITA]);
    m.prisma.finMapeamentoConta.findMany.mockResolvedValue([{ planoCodigo: "1.1" }]);
    m.prisma.finTitulo.findFirst.mockReset();
    m.prisma.finTitulo.findMany.mockClear();
    m.prisma.finMapeamentoConta.findMany.mockClear();
  });

  it("nasce a receber (aprovada), sem passar por aprovação", async () => {
    expect(await salvarTitulo(REC)).toEqual({ ok: true, id: "t1" });
    expect(tx.finTitulo.create.mock.calls[0][0].data).toMatchObject({ natureza: "RECEBER", etapa: "APROVADO" });
    expect(tx.finEvento.create.mock.calls[0][0].data).toMatchObject({ evento: "criar", para: "APROVADO" });
    expect(m.prisma.finMapeamentoConta.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "filial", origem: "ERP" });
  });

  it("conta a pagar continua nascendo em rascunho e não olha o ERP", async () => {
    expect(await salvarTitulo(INPUT)).toEqual({ ok: true, id: "t1" });
    expect(tx.finTitulo.create.mock.calls[0][0].data).toMatchObject({ natureza: "PAGAR", etapa: "RASCUNHO" });
    expect(m.prisma.finMapeamentoConta.findMany).not.toHaveBeenCalled();
  });

  it("recusa conta de despesa e conta que já vem do ERP", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", codigo: "4.2.01", grupoDre: "DESPESA_OCUPACAO" }]);
    expect(await salvarTitulo(REC)).toEqual({ ok: false, error: "Conta a receber só em conta de receita (grupos 1, 5 ou 7 do plano)." });
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", codigo: "1.1", grupoDre: "RECEITA_BRUTA" }]);
    expect(await salvarTitulo(REC)).toEqual({ ok: false, error: "Esta receita já vem do sistema da clínica (ERP): lançar aqui contaria em dobro." });
    expect(tx.finTitulo.create).not.toHaveBeenCalled();
  });

  it("não usa cartão, reembolso nem documento da caixa", async () => {
    const erro = { ok: false, error: "Conta a receber não usa cartão, reembolso nem documento da caixa." };
    expect(await salvarTitulo({ ...REC, cartaoId: "cc" })).toEqual(erro);
    expect(await salvarTitulo({ ...REC, reembolsoContraparteId: "ana" })).toEqual(erro);
    expect(await salvarTitulo({ ...REC, documentoId: "d1" })).toEqual(erro);
  });

  it("corrige a conta a receber em aberto e ela continua a receber", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ etapa: "APROVADO", versao: 3 });
    tx.finTitulo.updateMany.mockResolvedValue({ count: 1 });
    expect(await salvarTitulo({ ...REC, id: "t9" })).toEqual({ ok: true, id: "t9" });
    expect(m.prisma.finTitulo.findFirst.mock.calls[0][0].where).toEqual({ id: "t9", entidadeId: "filial", natureza: "RECEBER" });
    expect(tx.finTitulo.updateMany.mock.calls[0][0].data).toMatchObject({ etapa: "APROVADO" });
  });

  it("cancelada ou recebida não se corrige", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ etapa: "CANCELADO", versao: 3 });
    expect(await salvarTitulo({ ...REC, id: "t9" })).toEqual({ ok: false, error: "Só dá para corrigir conta a receber em aberto." });
  });

  it("na conta a receber, a única ação por aqui é cancelar", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ id: "t9", natureza: "RECEBER", etapa: "APROVADO", versao: 1, valorCentavos: BigInt(100), contraparteId: null, descricao: "x" });
    expect(await acaoTitulo("t9", "pagar")).toEqual({ ok: false, error: "Conta a receber: por aqui, só cancelar." });
  });

  it("não se lança já recebida (o recebimento vem na próxima etapa)", async () => {
    expect(await lancarJaPago(REC, { data: "2026-12-07", contaBancariaId: "b1", pagoCentavos: 18000 })).toEqual({ ok: false, error: "Conta a receber não se lança já recebida." });
  });

  it("a tela de receber lista só contas a receber, só contas do plano que aceitam e só a ação cancelar", async () => {
    m.prisma.finPlanoConta.findMany.mockResolvedValue([RECEITA, { id: "b", codigo: "1.1", grupoDre: "RECEITA_BRUTA" }, { id: "c", codigo: "4.2.01", grupoDre: "DESPESA_OCUPACAO" }].map((c) => ({ ...c, nome: c.codigo, palavrasChave: [] })));
    m.prisma.finTitulo.findMany.mockResolvedValue([
      { id: "t1", descricao: "Aluguel", contraparteId: null, contraparte: null, reembolsoContraparteId: null, reembolso: null, documentoNumero: null, dataEmissao: new Date("2026-12-07T00:00:00Z"), dataCompetencia: new Date("2026-12-01T00:00:00Z"), apropriacaoMeses: 1, valorCentavos: BigInt(5000), etapa: "APROVADO", origem: "CONECTA", origemId: null, parcelas: [{ id: "p1", vencimento: new Date("2026-12-20T00:00:00Z"), forma: "PIX", linhaDigitavel: null, valorCentavos: BigInt(5000), cartaoId: null }], rateios: [] },
    ]);
    const r = await getContasPagar(undefined, "RECEBER");
    expect(m.prisma.finTitulo.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "filial", natureza: "RECEBER" });
    expect(r).toMatchObject({ contas: [{ id: "a" }], natureza: "RECEBER", titulos: [{ id: "t1", acoes: ["cancelar"], editavel: true, podePagar: true }] });
    expect(r.ok && r.contas).toHaveLength(1);
  });
});

describe("recebimento (2e-2)", () => {
  const REC = { ...INPUT, natureza: "RECEBER" as const, descricao: "Aluguel de sala" };
  beforeEach(() => {
    prepararSalvar();
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a", codigo: "1.7", grupoDre: "RECEITA_BRUTA" }]);
    m.prisma.finMapeamentoConta.findMany.mockResolvedValue([]);
    m.prisma.finTitulo.findFirst.mockReset();
    m.prisma.finMovimento.count.mockReset().mockResolvedValue(0);
  });
  afterEach(() => m.prisma.finMovimento.findMany.mockReset().mockResolvedValue([]));

  it("recebida em parte: mostra o recebido positivo e o que falta, segue recebível, sem corrigir nem cancelar", async () => {
    m.prisma.finTitulo.findMany.mockResolvedValue([
      { id: "t1", descricao: "Aluguel", contraparteId: null, contraparte: null, reembolsoContraparteId: null, reembolso: null, documentoNumero: null, dataEmissao: new Date("2026-12-07T00:00:00Z"), dataCompetencia: new Date("2026-12-01T00:00:00Z"), apropriacaoMeses: 1, valorCentavos: BigInt(5000), etapa: "APROVADO", origem: "CONECTA", origemId: null, parcelas: [{ id: "p1", vencimento: new Date("2026-12-20T00:00:00Z"), forma: "PIX", linhaDigitavel: null, valorCentavos: BigInt(5000), cartaoId: null }], rateios: [] },
    ]);
    m.prisma.finMovimento.findMany.mockResolvedValue([
      { id: "m1", parcelaId: "p1", dataCaixa: new Date("2026-12-07T00:00:00Z"), valorCentavos: BigInt(4000), principalCentavos: BigInt(4000), conta: { apelido: "Itaú" }, conciliacoes: [], comprovante: null },
    ]);
    const r = await getContasPagar(undefined, "RECEBER");
    expect(r).toMatchObject({ titulos: [{ podePagar: true, faltaCentavos: 1000, acoes: [], editavel: false, baixas: [{ pagoCentavos: 4000 }] }] });
  });

  it("não corrige conta a receber que já tem recebimento", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ etapa: "APROVADO", versao: 1 });
    m.prisma.finMovimento.count.mockResolvedValue(1);
    expect(await salvarTitulo({ ...REC, id: "t9" })).toEqual({ ok: false, error: "Conta a receber com recebimento: estorne o recebimento antes de corrigir." });
    expect(m.prisma.finMovimento.count.mock.calls[0][0].where).toEqual({ tipo: "BAIXA", estorno: { is: null }, parcela: { tituloId: "t9" } });
    expect(tx.finTitulo.updateMany).not.toHaveBeenCalled();
  });

  it("não cancela conta a receber que já tem recebimento", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ id: "t9", natureza: "RECEBER", etapa: "APROVADO", versao: 1, valorCentavos: BigInt(100), contraparteId: null, descricao: "x" });
    m.prisma.finMovimento.count.mockResolvedValue(1);
    expect(await acaoTitulo("t9", "cancelar", { motivo: "errado" })).toEqual({ ok: false, error: "Título com pagamento: estorne o pagamento antes." });
  });
});

describe("cancelar conta a pagar já paga em parte", () => {
  const PAGAR = { id: "t9", natureza: "PAGAR", etapa: "AGENDADO", versao: 1, valorCentavos: BigInt(5000), contraparteId: null, descricao: "Luz" };
  const LINHA = { id: "t1", descricao: "Luz", contraparteId: null, contraparte: null, reembolsoContraparteId: null, reembolso: null, documentoNumero: null, dataEmissao: new Date("2026-12-07T00:00:00Z"), dataCompetencia: new Date("2026-12-01T00:00:00Z"), apropriacaoMeses: 1, valorCentavos: BigInt(5000), etapa: "AGENDADO", origem: "CONECTA", origemId: null, parcelas: [{ id: "p1", vencimento: new Date("2026-12-20T00:00:00Z"), forma: "PIX", linhaDigitavel: null, valorCentavos: BigInt(5000), cartaoId: null }], rateios: [] };
  beforeEach(() => {
    prepararSalvar();
    m.prisma.finTitulo.findFirst.mockReset().mockResolvedValue(PAGAR);
    m.prisma.finMovimento.count.mockReset().mockResolvedValue(0);
    tx.finTitulo.updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => m.prisma.finMovimento.findMany.mockReset().mockResolvedValue([]));

  it("com pagamento não estornado: recusa e não mexe na conta", async () => {
    m.prisma.finMovimento.count.mockResolvedValue(1);
    expect(await acaoTitulo("t9", "cancelar", { motivo: "errado" })).toEqual({ ok: false, error: "Título com pagamento: estorne o pagamento antes." });
    expect(m.prisma.finMovimento.count.mock.calls[0][0].where).toEqual({ tipo: "BAIXA", estorno: { is: null }, parcela: { tituloId: "t9" } });
    expect(tx.finTitulo.updateMany).not.toHaveBeenCalled();
  });

  it("sem pagamento (ou estornado): cancela", async () => {
    expect(await acaoTitulo("t9", "cancelar", { motivo: "errado" })).toMatchObject({ ok: true });
    expect(tx.finTitulo.updateMany.mock.calls[0][0].data).toMatchObject({ etapa: "CANCELADO", status: "CANCELADO" });
  });

  it("a linha paga em parte não oferece Cancelar; a sem pagamento oferece", async () => {
    m.prisma.finTitulo.findMany.mockResolvedValue([LINHA, { ...LINHA, id: "t2", parcelas: [{ ...LINHA.parcelas[0], id: "p2" }] }]);
    m.prisma.finMovimento.findMany.mockResolvedValue([
      { id: "m1", parcelaId: "p1", dataCaixa: new Date("2026-12-07T00:00:00Z"), valorCentavos: BigInt(-2000), principalCentavos: BigInt(2000), conta: { apelido: "Itaú" }, conciliacoes: [], comprovante: null },
    ]);
    const r = await getContasPagar();
    if (!r.ok) throw new Error("falhou");
    expect(r.titulos.find((t) => t.id === "t1")?.acoes).not.toContain("cancelar");
    expect(r.titulos.find((t) => t.id === "t2")?.acoes).toContain("cancelar");
  });
});

describe("mês fechado (trava no banco)", () => {
  beforeEach(() => prepararSalvar());
  it("a recusa do gatilho chega à tela com a frase do banco", async () => {
    tx.finTituloApropriacao.createMany.mockRejectedValue(new Error("ERROR: BLOQUEIO|O mês 11/2026 está fechado. Para mudar algo nele, reabra o mês na Pasta do mês.|"));
    expect(await salvarTitulo({ ...INPUT, competenciaInicio: "2026-11" })).toEqual({ ok: false, error: "O mês 11/2026 está fechado. Para mudar algo nele, reabra o mês na Pasta do mês." });
  });
});

describe("mês fechado (fatia 2)", () => {
  const PAGAR_AG = { id: "t9", natureza: "PAGAR", etapa: "AGUARDANDO_APROVACAO", versao: 1, valorCentavos: BigInt(100), contraparteId: null, descricao: "x" };
  beforeEach(() => {
    prepararSalvar();
    m.prisma.finFechamentoMensal.findMany.mockResolvedValue([{ competencia: "2026-10" }, { competencia: "2026-11" }]);
    tx.finTitulo.updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => {
    m.prisma.finFechamentoMensal.findMany.mockReset().mockResolvedValue([]);
    m.prisma.finTituloApropriacao.findMany.mockReset().mockResolvedValue([]);
    m.prisma.finTitulo.findFirst.mockReset();
  });

  it("conta nova com competência em mês fechado: a parte vai para o 1º mês aberto como ajuste, com aviso", async () => {
    const r = await salvarTitulo({ ...INPUT, competenciaInicio: "2026-11", meses: 2 });
    expect(m.prisma.finFechamentoMensal.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "filial", status: "FECHADO" });
    expect(tx.finTituloApropriacao.createMany.mock.calls[0][0].data).toMatchObject([{ competencia: new Date("2026-12-01T00:00:00Z"), valorCentavos: BigInt(18000), ajusteDeMesesFechados: true }]);
    expect(r).toEqual({ ok: true, id: "t1", aviso: "A parte que caía em mês fechado entrou em 12/2026, como ajuste." });
  });

  it("conta em mês aberto: sem ajuste e sem aviso", async () => {
    expect(await salvarTitulo({ ...INPUT, competenciaInicio: "2026-12" })).toEqual({ ok: true, id: "t1" });
    expect(tx.finTituloApropriacao.createMany.mock.calls[0][0].data).toMatchObject([{ competencia: new Date("2026-12-01T00:00:00Z"), ajusteDeMesesFechados: false }]);
  });

  it("aprovar conta com parte em mês fechado: recusa, pois mudaria a DRE dele", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue(PAGAR_AG);
    m.prisma.finTituloApropriacao.findMany.mockResolvedValue([{ competencia: new Date("2026-11-01T00:00:00Z") }, { competencia: new Date("2026-10-01T00:00:00Z") }]);
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "filial", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" });
    expect(await acaoTitulo("t9", "aprovar")).toEqual({ ok: false, error: "A conta tem parte em 10/2026, mês fechado: isso mudaria o resultado dele. Reabra o mês na Pasta do mês." });
    expect(m.prisma.finTituloApropriacao.findMany.mock.calls[0][0].where).toEqual({ rateio: { tituloId: "t9" }, competencia: { in: [new Date("2026-10-01T00:00:00Z"), new Date("2026-11-01T00:00:00Z")] } });
    expect(tx.finTitulo.updateMany).not.toHaveBeenCalled();
  });

  it("mudança que não mexe na DRE (rejeitar) nem consulta as partes", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue(PAGAR_AG);
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "filial", userId: "u1", clinicId: "c1", escritorioId: "x", viaBpo: true, papel: "SOCIO" });
    expect(await acaoTitulo("t9", "rejeitar", { motivo: "valor errado" })).toMatchObject({ ok: true });
    expect(m.prisma.finTituloApropriacao.findMany).not.toHaveBeenCalled();
  });
});

describe("régua de cobrança (fatia 1)", () => {
  const T1 = { id: "t1", descricao: "Aluguel sala 3", contraparteId: "k1", contraparte: { nome: "Dr. Caio", telefone: "(71) 99999-1234", email: "caio@x.com" }, reembolsoContraparteId: null, reembolso: null, documentoNumero: null, dataEmissao: new Date("2026-11-20T00:00:00Z"), dataCompetencia: new Date("2026-11-01T00:00:00Z"), apropriacaoMeses: 1, valorCentavos: BigInt(5000), etapa: "APROVADO", origem: "CONECTA", origemId: null, parcelas: [{ id: "p1", vencimento: new Date("2026-12-01T00:00:00Z"), forma: "PIX", linhaDigitavel: null, valorCentavos: BigInt(5000), cartaoId: null }], rateios: [] };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
    m.prisma.finTitulo.findMany.mockResolvedValue([T1]);
    m.prisma.finEntidade.findUnique.mockResolvedValue({ nome: "Clínica Vida" });
  });
  afterEach(() => {
    vi.useRealTimers();
    m.prisma.finCobranca.findMany.mockReset().mockResolvedValue([]);
    m.prisma.finMovimento.findMany.mockReset().mockResolvedValue([]);
  });

  it("recebida em parte e 9 dias atrasada, já cobrada no +1: o passo de hoje é o +7, com o que falta", async () => {
    m.prisma.finMovimento.findMany.mockResolvedValue([{ id: "m1", parcelaId: "p1", dataCaixa: new Date("2026-12-02T00:00:00Z"), valorCentavos: BigInt(4000), principalCentavos: BigInt(4000), conta: { apelido: "Itaú" }, conciliacoes: [], comprovante: null }]);
    m.prisma.finCobranca.findMany.mockResolvedValue([{ tituloId: "t1", passo: 1, canal: "WHATSAPP", feitoEm: new Date("2026-12-02T13:00:00Z") }]);
    const r = await getContasPagar(undefined, "RECEBER");
    expect(m.prisma.finCobranca.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "filial", tituloId: { in: ["t1"] } });
    const texto = "Olá! Aqui é da Clínica Vida. Aluguel sala 3, de R$ 10,00, venceu em 01/12/2026 e segue em aberto. Pode nos dizer quando consegue pagar? Se já pagou, desconsidere esta mensagem.";
    expect(r).toMatchObject({ cobrancaDisponivel: true, titulos: [{ cobranca: { feitas: [{ passo: 1, canal: "WHATSAPP", em: "2026-12-02" }], devido: { passo: 7, dias: 9, mensagem: texto, whatsapp: `https://wa.me/5571999991234?text=${encodeURIComponent(texto)}`, email: "caio@x.com" } } }] });
  });

  it("com chave Pix: código em toda conta em aberto, também fora do dia de cobrar, e na mensagem", async () => {
    m.prisma.finEntidade.findUnique.mockResolvedValue({ nome: "Clínica Vida", pixChave: "financeiro@vida.com", pixNome: null, clinic: { city: "Salvador" } });
    const codigo = expect.stringContaining("540550.005802BR5912Clinica Vida6008Salvador");
    expect(await getContasPagar(undefined, "RECEBER")).toMatchObject({ titulos: [{ cobranca: { pix: codigo, devido: { mensagem: codigo } } }] });
    vi.setSystemTime(new Date("2026-11-21T15:00:00Z"));
    expect(await getContasPagar(undefined, "RECEBER")).toMatchObject({ titulos: [{ cobranca: { pix: codigo, devido: null } }] });
    m.prisma.finTitulo.findMany.mockResolvedValue([{ ...T1, etapa: "CANCELADO" }]);
    expect(await getContasPagar(undefined, "RECEBER")).toMatchObject({ titulos: [{ cobranca: { pix: null } }] });
  });

  it("recebida toda: sai da fila (mas o histórico fica)", async () => {
    m.prisma.finMovimento.findMany.mockResolvedValue([{ id: "m1", parcelaId: "p1", dataCaixa: new Date("2026-12-02T00:00:00Z"), valorCentavos: BigInt(5000), principalCentavos: BigInt(5000), conta: { apelido: "Itaú" }, conciliacoes: [], comprovante: null }]);
    const r = await getContasPagar(undefined, "RECEBER");
    expect(r).toMatchObject({ titulos: [{ cobranca: { feitas: [], devido: null } }] });
  });

  it("passo de hoje já feito, ou conta cancelada: fora da fila", async () => {
    m.prisma.finCobranca.findMany.mockResolvedValue([{ tituloId: "t1", passo: 7, canal: "PULADO", feitoEm: new Date("2026-12-09T13:00:00Z") }]);
    expect(await getContasPagar(undefined, "RECEBER")).toMatchObject({ titulos: [{ cobranca: { devido: null } }] });
    m.prisma.finCobranca.findMany.mockResolvedValue([]);
    m.prisma.finTitulo.findMany.mockResolvedValue([{ ...T1, etapa: "CANCELADO" }]);
    expect(await getContasPagar(undefined, "RECEBER")).toMatchObject({ titulos: [{ cobranca: { devido: null } }] });
  });

  it("sem a migration da régua, a tela segue sem a fila", async () => {
    m.prisma.finCobranca.findMany.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("x", { code: "P2021", clientVersion: "5" }));
    const r = await getContasPagar(undefined, "RECEBER");
    expect(r).toMatchObject({ cobrancaDisponivel: false, titulos: [{ cobranca: null }] });
  });

  it("contas a pagar não consultam a régua", async () => {
    await getContasPagar();
    expect(m.prisma.finCobranca.findMany).not.toHaveBeenCalled();
  });
});
