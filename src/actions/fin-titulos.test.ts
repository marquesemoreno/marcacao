import { beforeEach, describe, expect, it, vi } from "vitest";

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
      finTitulo: vazio(),
      finContaBancaria: vazio(),
      finMovimento: vazio(),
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

import { getContasPagar, salvarTitulo } from "./fin-titulos";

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

describe("reembolsável (2c)", () => {
  const tx = {
    finTitulo: { create: vi.fn(), updateMany: vi.fn() },
    finEvento: { create: vi.fn() },
    finTituloRateio: { create: vi.fn(), deleteMany: vi.fn() },
    finTituloApropriacao: { createMany: vi.fn() },
    finParcela: { create: vi.fn(), deleteMany: vi.fn() },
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
  beforeEach(() => {
    for (const t of Object.values(tx)) for (const f of Object.values(t)) f.mockReset();
    tx.finTitulo.create.mockResolvedValue({ id: "t1" });
    tx.finTituloRateio.create.mockResolvedValue({ id: "r1" });
    Object.assign(m.prisma, { $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) });
    m.prisma.finPlanoConta.findMany.mockResolvedValue([{ id: "a" }]);
    m.prisma.finContraparte.findFirst.mockReset();
  });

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
