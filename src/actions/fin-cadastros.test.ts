import { beforeEach, describe, expect, it, vi } from "vitest";

/** Contas bancárias (1e): cheque especial, cartão e a conta que paga a fatura, conferidos no servidor. */

type Conta = { id: string; entidadeId: string; tipo: string; ativo: boolean; apelido: string; cartaoContaPagamentoId?: string | null };
const m = vi.hoisted(() => ({
  contas: [] as Conta[],
  prisma: { finContaBancaria: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() } },
  resolveFinEntidade: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/lib/token-crypto", () => ({ encryptToken: vi.fn() }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/fin/trava-gestao", () => ({ podeCadastrar: vi.fn() }));
vi.mock("@/lib/fin/plano-entidade", () => ({ planoDe: vi.fn() }));

import { saveContaBancaria, setContaAtiva } from "./fin-cadastros";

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
  for (const f of Object.values(m.prisma.finContaBancaria)) f.mockReset();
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
