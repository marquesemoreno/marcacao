import { beforeEach, describe, expect, it, vi } from "vitest";

/** Contas bancárias (1e): cheque especial, cartão e a conta que paga a fatura, conferidos no servidor. */

type Conta = { id: string; entidadeId: string; tipo: string; ativo: boolean; apelido: string; cartaoContaPagamentoId?: string | null };
const m = vi.hoisted(() => ({
  contas: [] as Conta[],
  prisma: {
    finContaBancaria: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    finContraparte: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    finPlanoConta: { findFirst: vi.fn() },
    finCentroCusto: { findFirst: vi.fn() },
    finEntidade: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn() },
  },
  planoDe: vi.fn(),
  resolveFinEntidade: vi.fn(),
  recordAudit: vi.fn(),
  consumeSecondFactor: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/second-factor", () => ({ consumeSecondFactor: m.consumeSecondFactor }));
vi.mock("@/lib/token-crypto", () => ({ encryptToken: vi.fn() }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/trava-gestao", () => ({ podeCadastrar: vi.fn() }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: m.planoDe }));

import { saveChavePix, saveContaBancaria, saveContraparte, setContaAtiva } from "./fin-cadastros";

const CTX = { entidadeId: "ent-1", userId: "u1", clinicId: "clinic-1", escritorioId: null, viaBpo: false, papel: "GESTOR" as const };
/** findFirst de verdade sobre a lista: cada chave do where tem de bater (tipo aceita { not }). */
const bate = (c: Conta, w: Record<string, unknown>) =>
  Object.entries(w).every(([k, v]) => (v && typeof v === "object" && "not" in v ? (c as Record<string, unknown>)[k] !== (v as { not: unknown }).not : (c as Record<string, unknown>)[k] === v));
const BASE = { tipo: "CORRENTE", apelido: "Itaú PJ", bancoCodigo: "341", agencia: null, conta: null, saldoInicialCentavos: 0, saldoInicialData: "2026-12-01" };
const SEM = { limiteCentavos: null, taxaBp: null, fechamentoDia: null, vencimentoDia: null, contaPagamentoId: null };
const CARTAO = { ...BASE, tipo: "CARTAO_CREDITO", apelido: "Cartão TESTE", bancoCodigo: null, ...SEM, fechamentoDia: 5, vencimentoDia: 15, contaPagamentoId: "itau" };

beforeEach(() => {
  m.contas = [
    { id: "itau", entidadeId: "ent-1", tipo: "CORRENTE", ativo: true, apelido: "Itaú PJ" },
    { id: "poup", entidadeId: "ent-1", tipo: "POUPANCA", ativo: true, apelido: "Poupança" },
    { id: "velha", entidadeId: "ent-1", tipo: "CORRENTE", ativo: false, apelido: "Antiga" },
    { id: "dela", entidadeId: "ent-2", tipo: "CORRENTE", ativo: true, apelido: "De outra" },
    { id: "visa", entidadeId: "ent-1", tipo: "CARTAO_CREDITO", ativo: true, apelido: "Visa", cartaoContaPagamentoId: "itau" },
  ];
  for (const t of Object.values(m.prisma)) for (const f of Object.values(t)) f.mockReset();
  m.prisma.finContaBancaria.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => m.contas.find((c) => bate(c, where)) ?? null);
  m.prisma.finContaBancaria.create.mockResolvedValue({ id: "nova" });
  m.prisma.finContaBancaria.update.mockResolvedValue({ id: "itau" });
  m.prisma.finContaBancaria.updateMany.mockResolvedValue({ count: 1 });
  m.resolveFinEntidade.mockResolvedValue(CTX);
  m.recordAudit.mockResolvedValue(undefined);
});

describe("saveContaBancaria · cheque especial e cartão", () => {
  it("conta corrente grava limite e taxa (limite em BigInt) e apaga os campos de cartão", async () => {
    expect(await saveContaBancaria({ ...BASE, ...SEM, limiteCentavos: 500_000, taxaBp: 790 })).toEqual({ ok: true, id: "nova" });
    expect(m.prisma.finContaBancaria.create.mock.calls[0][0].data).toMatchObject({
      chequeEspecialLimiteCentavos: BigInt(500_000),
      chequeEspecialTaxaBp: 790,
      cartaoFechamentoDia: null,
      cartaoVencimentoDia: null,
      cartaoContaPagamentoId: null,
    });
  });

  it("cartão pago por conta corrente ativa da empresa", async () => {
    expect(await saveContaBancaria(CARTAO)).toEqual({ ok: true, id: "nova" });
    expect(m.prisma.finContaBancaria.create.mock.calls[0][0].data).toMatchObject({ cartaoFechamentoDia: 5, cartaoVencimentoDia: 15, cartaoContaPagamentoId: "itau", chequeEspecialLimiteCentavos: null });
  });

  it.each([
    ["de outra empresa", "dela"],
    ["desativada", "velha"],
    ["que não é conta corrente", "poup"],
    ["que não existe", "nada"],
  ])("cartão pago por conta %s: recusa", async (_, contaPagamentoId) => {
    expect(await saveContaBancaria({ ...CARTAO, contaPagamentoId })).toEqual({ ok: false, error: "A fatura do cartão é paga por uma conta corrente ativa desta empresa." });
    expect(m.prisma.finContaBancaria.create).not.toHaveBeenCalled();
  });

  it("conta que vira cartão não pode pagar a si mesma", async () => {
    expect(await saveContaBancaria({ ...CARTAO, id: "itau", contaPagamentoId: "itau" })).toEqual({ ok: false, error: "A fatura do cartão é paga por uma conta corrente ativa desta empresa." });
    expect(m.prisma.finContaBancaria.update).not.toHaveBeenCalled();
  });

  it("conta corrente que paga um cartão ativo não muda de tipo", async () => {
    expect(await saveContaBancaria({ ...BASE, ...SEM, id: "itau", tipo: "POUPANCA" })).toEqual({ ok: false, error: "Esta conta paga o cartão Visa: troque a conta que paga o cartão antes." });
    expect(m.prisma.finContaBancaria.update).not.toHaveBeenCalled();
  });

  it("regra do cheque especial recusada no servidor", async () => {
    expect(await saveContaBancaria({ ...BASE, ...SEM, taxaBp: 500 })).toEqual({ ok: false, error: "Informe o limite do cheque especial antes da taxa." });
  });
});

describe("setContaAtiva", () => {
  it("não desativa a conta que paga um cartão ativo", async () => {
    expect(await setContaAtiva("itau", false)).toEqual({ ok: false, error: "Esta conta paga o cartão Visa: troque a conta que paga o cartão antes." });
    expect(m.prisma.finContaBancaria.updateMany).not.toHaveBeenCalled();
  });

  it("com o cartão desativado, desativa; reativar nunca é barrado", async () => {
    m.contas.find((c) => c.id === "visa")!.ativo = false;
    expect(await setContaAtiva("itau", false)).toEqual({ ok: true });
    m.contas.find((c) => c.id === "visa")!.ativo = true;
    expect(await setContaAtiva("itau", true)).toEqual({ ok: true });
  });
});

describe("saveContraparte · sócio, funcionário e padrões (1f)", () => {
  const CP = { tipo: "SOCIO", nome: "Dra. Ana", documento: null, registroAns: null, prazoRecebimentoDias: null, email: null, telefone: null };
  beforeEach(() => {
    m.planoDe.mockResolvedValue("matriz");
    m.prisma.finContraparte.create.mockResolvedValue({ id: "cp-novo" });
    m.prisma.finContraparte.update.mockResolvedValue({ id: "cp-1" });
    m.prisma.finContraparte.findFirst.mockResolvedValue({ id: "cp-1" });
    m.prisma.finPlanoConta.findFirst.mockResolvedValue({ id: "conta-1" });
    m.prisma.finCentroCusto.findFirst.mockResolvedValue({ id: "centro-1" });
  });

  it("sócio com conta e centro padrão: confere a conta no plano que vale e o centro da empresa, e grava", async () => {
    expect(await saveContraparte({ ...CP, contaPadraoId: "conta-1", centroPadraoId: "centro-1" })).toEqual({ ok: true, id: "cp-novo" });
    expect(m.prisma.finPlanoConta.findFirst.mock.calls[0][0].where).toEqual({ id: "conta-1", entidadeId: "matriz", aceitaLancamento: true, ativo: true });
    expect(m.prisma.finCentroCusto.findFirst.mock.calls[0][0].where).toEqual({ id: "centro-1", entidadeId: "ent-1", ativo: true });
    expect(m.prisma.finContraparte.create.mock.calls[0][0].data).toMatchObject({ tipo: "SOCIO", contaPadraoId: "conta-1", centroPadraoId: "centro-1" });
  });

  it("funcionário sem padrões: não consulta plano nem centro e grava os padrões vazios", async () => {
    expect(await saveContraparte({ ...CP, tipo: "FUNCIONARIO", id: "cp-1", contaPadraoId: null, centroPadraoId: null })).toEqual({ ok: true, id: "cp-1" });
    expect(m.prisma.finPlanoConta.findFirst).not.toHaveBeenCalled();
    expect(m.prisma.finCentroCusto.findFirst).not.toHaveBeenCalled();
    expect(m.prisma.finContraparte.update.mock.calls[0][0].data).toMatchObject({ tipo: "FUNCIONARIO", contaPadraoId: null, centroPadraoId: null });
  });

  it("forma de pagamento padrão (2b): grava a da lista, vazio limpa, fora da lista recusa sem gravar", async () => {
    expect(await saveContraparte({ ...CP, contaPadraoId: null, centroPadraoId: null, formaPadrao: "DEBITO_AUTOMATICO" })).toEqual({ ok: true, id: "cp-novo" });
    expect(m.prisma.finContraparte.create.mock.calls[0][0].data).toMatchObject({ formaPadrao: "DEBITO_AUTOMATICO" });
    expect(await saveContraparte({ ...CP, id: "cp-1", contaPadraoId: null, centroPadraoId: null, formaPadrao: null })).toEqual({ ok: true, id: "cp-1" });
    expect(m.prisma.finContraparte.update.mock.calls[0][0].data).toMatchObject({ formaPadrao: null });
    expect(await saveContraparte({ ...CP, contaPadraoId: null, centroPadraoId: null, formaPadrao: "CONVENIO" })).toEqual({ ok: false, error: "Forma de pagamento padrão inválida." });
    expect(await saveContraparte({ ...CP, contaPadraoId: null, centroPadraoId: null, formaPadrao: "toString" })).toEqual({ ok: false, error: "Forma de pagamento padrão inválida." });
    expect(m.prisma.finContraparte.create).toHaveBeenCalledTimes(1);
  });

  it("conta fora do plano que vale (outra empresa, desativada, grupo) ou centro de outra empresa: recusa sem gravar", async () => {
    m.prisma.finPlanoConta.findFirst.mockResolvedValueOnce(null);
    expect(await saveContraparte({ ...CP, contaPadraoId: "dela", centroPadraoId: null })).toEqual({ ok: false, error: "Conta padrão: escolha uma conta ativa do plano." });
    m.prisma.finCentroCusto.findFirst.mockResolvedValueOnce(null);
    expect(await saveContraparte({ ...CP, contaPadraoId: null, centroPadraoId: "dele" })).toEqual({ ok: false, error: "Centro padrão: escolha um centro de custo ativo desta empresa." });
    expect(m.prisma.finContraparte.create).not.toHaveBeenCalled();
  });
});

describe("saveChavePix", () => {
  const PIX = { chave: "11.222.333/0001-81", nome: " Clínica Vida " };
  const USER = { id: "u1", totpSecret: "s", totpEnabledAt: new Date(), totpLastStep: null, totpRecoveryCodes: [] };
  beforeEach(() => {
    m.consumeSecondFactor.mockReset().mockResolvedValue("TOTP");
    m.prisma.user.findUnique.mockResolvedValue(USER);
    m.prisma.finEntidade.findUniqueOrThrow.mockResolvedValue({ pixChave: "antiga@x.com", pixNome: null });
    m.prisma.finEntidade.update.mockResolvedValue({});
  });

  it("com o código do app, grava a chave normalizada na empresa certa e registra quem trocou", async () => {
    expect(await saveChavePix(PIX, "123 456", "ent-1")).toEqual({ ok: true });
    expect(m.resolveFinEntidade).toHaveBeenCalledWith("ent-1", "fin.lancar");
    expect(m.consumeSecondFactor).toHaveBeenCalledWith(USER, "123456");
    const depois = { pixChave: "11222333000181", pixNome: "Clínica Vida" };
    expect(m.prisma.finEntidade.update).toHaveBeenCalledWith({ where: { id: "ent-1" }, data: depois });
    expect(m.recordAudit.mock.lastCall![0]).toMatchObject({ userId: "u1", action: "fin.pix.update", entityId: "ent-1", before: { pixChave: "antiga@x.com" }, after: depois });
  });

  it("chave vazia remove; também pede o código", async () => {
    expect(await saveChavePix({ chave: " ", nome: "x" }, undefined)).toMatchObject({ ok: false, precisa2fa: true });
    expect(await saveChavePix({ chave: " ", nome: "x" }, "123456")).toEqual({ ok: true });
    expect(m.prisma.finEntidade.update.mock.calls).toEqual([[{ where: { id: "ent-1" }, data: { pixChave: null, pixNome: null } }]]);
  });

  it("sem código, código errado ou verificação desligada: não grava", async () => {
    expect(await saveChavePix(PIX)).toMatchObject({ ok: false, precisa2fa: true });
    m.consumeSecondFactor.mockResolvedValueOnce(null);
    expect(await saveChavePix(PIX, "000000")).toMatchObject({ ok: false, error: "Código de verificação inválido." });
    m.prisma.user.findUnique.mockResolvedValueOnce({ ...USER, totpEnabledAt: null });
    expect(await saveChavePix(PIX, "123456")).toMatchObject({ ok: false, error: expect.stringContaining("Minha conta") });
    expect(m.prisma.finEntidade.update).not.toHaveBeenCalled();
  });

  it("CPF e quem não cobra são recusados antes de gastar o código", async () => {
    expect(await saveChavePix({ chave: "529.982.247-25", nome: "" }, "123456")).toMatchObject({ ok: false, error: expect.stringContaining("CPF") });
    m.resolveFinEntidade.mockResolvedValueOnce({ ...CTX, escritorioId: "x1" });
    expect(await saveChavePix(PIX, "123456")).toEqual({ ok: false, error: "A cobrança desta empresa é feita pelo escritório." });
    expect(m.consumeSecondFactor).not.toHaveBeenCalled();
    expect(m.prisma.finEntidade.update).not.toHaveBeenCalled();
  });
});
