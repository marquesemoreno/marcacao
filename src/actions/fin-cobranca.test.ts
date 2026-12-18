import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/** Régua de cobrança (fatia 1): registrar o passo cobrado pelo WhatsApp ou pulado. */

const m = vi.hoisted(() => ({
  prisma: { finTitulo: { findFirst: vi.fn() }, finCobranca: { create: vi.fn(), findMany: vi.fn(), delete: vi.fn() }, finMovimento: { findMany: vi.fn() } },
  resolveFinEntidade: vi.fn(),
  enviar: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/resend", () => ({ sendEmailViaResend: m.enviar }));

import { cobrarPorEmail, registrarCobranca } from "./fin-cobranca";

const erroBanco = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "5" });

beforeEach(() => {
  vi.resetAllMocks();
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", userId: "u1", papel: "ANALISTA", escritorioId: "x1" });
  m.prisma.finTitulo.findFirst.mockResolvedValue({ etapa: "APROVADO" });
  m.prisma.finCobranca.create.mockResolvedValue({});
});

describe("registrarCobranca", () => {
  it("grava passo, canal e quem fez, da conta a receber desta empresa", async () => {
    expect(await registrarCobranca("t1", 7, "WHATSAPP")).toEqual({ ok: true });
    expect(m.resolveFinEntidade).toHaveBeenCalledWith(undefined, "fin.lancar");
    expect(m.prisma.finTitulo.findFirst.mock.calls[0][0].where).toEqual({ id: "t1", entidadeId: "e1", natureza: "RECEBER" });
    expect(m.prisma.finCobranca.create.mock.calls[0][0].data).toEqual({ entidadeId: "e1", tituloId: "t1", passo: 7, canal: "WHATSAPP", feitoPor: "u1" });
  });

  it("recusa passo ou canal fora da régua, conta de fora e conta que não está em aberto", async () => {
    expect(await registrarCobranca("t1", 3, "WHATSAPP")).toEqual({ ok: false, error: "Passo inválido." });
    expect(await registrarCobranca("t1", 7, "SMS" as "WHATSAPP")).toEqual({ ok: false, error: "Passo inválido." });
    m.prisma.finTitulo.findFirst.mockResolvedValueOnce(null);
    expect(await registrarCobranca("t1", 7, "PULADO")).toEqual({ ok: false, error: "Conta não encontrada." });
    m.prisma.finTitulo.findFirst.mockResolvedValueOnce({ etapa: "CANCELADO" });
    expect(await registrarCobranca("t1", 7, "PULADO")).toEqual({ ok: false, error: "Esta conta não está em aberto." });
    expect(m.prisma.finCobranca.create).not.toHaveBeenCalled();
  });

  it("gestão com escritório e contador não cobram", async () => {
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "e1", userId: "u1", papel: "GESTOR", escritorioId: "x1" });
    expect(await registrarCobranca("t1", 7, "PULADO")).toEqual({ ok: false, error: "A cobrança desta empresa é feita pelo escritório." });
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "e1", userId: "u1", papel: "CONTADOR_LEITURA", escritorioId: null });
    expect(await registrarCobranca("t1", 7, "PULADO")).toEqual({ ok: false, error: "A cobrança desta empresa é feita pelo escritório." });
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "e1", userId: "u1", papel: "GESTOR", escritorioId: null });
    expect(await registrarCobranca("t1", 7, "PULADO")).toEqual({ ok: true });
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "e1", userId: "u1", papel: "SOCIO", escritorioId: "x1" });
    expect(await registrarCobranca("t1", 7, "PULADO")).toEqual({ ok: true });
  });

  it("duas pessoas no mesmo passo: a segunda é avisada; sem a migration, explica", async () => {
    m.prisma.finCobranca.create.mockRejectedValueOnce(erroBanco("P2002"));
    expect(await registrarCobranca("t1", 7, "WHATSAPP")).toEqual({ ok: false, error: "Este passo já foi registrado por outra pessoa." });
    m.prisma.finCobranca.create.mockRejectedValueOnce(erroBanco("P2021"));
    expect(await registrarCobranca("t1", 7, "WHATSAPP")).toEqual({ ok: false, error: "A régua de cobrança fica disponível depois que a atualização do banco for aplicada." });
  });
});

describe("cobrarPorEmail (fatia 2)", () => {
  const CONTA = { etapa: "APROVADO", descricao: "Aluguel sala 3", contraparte: { telefone: null, email: "caio@x.com" }, parcelas: [{ id: "p1", vencimento: new Date("2026-12-01T00:00:00Z"), valorCentavos: BigInt(5000) }], entidade: { nome: "Clínica Vida", clinic: { whatsapp: "(71) 99999-0000", phone: null } } };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("BROADCAST_EMAIL_FROM", "Clínica <avisos@conecta.com.br>");
    m.prisma.finTitulo.findFirst.mockResolvedValue(CONTA);
    m.prisma.finMovimento.findMany.mockResolvedValue([{ principalCentavos: BigInt(4000) }]);
    m.prisma.finCobranca.findMany.mockResolvedValue([{ passo: 1 }]);
    m.prisma.finCobranca.create.mockResolvedValue({ id: "cob1" });
    m.enviar.mockResolvedValue({ success: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("reserva o passo de hoje e envia com o que falta, do nome da clínica, sem repetir", async () => {
    expect(await cobrarPorEmail("t1")).toEqual({ ok: true });
    expect(m.prisma.finTitulo.findFirst.mock.calls[0][0].where).toEqual({ id: "t1", entidadeId: "e1", natureza: "RECEBER" });
    expect(m.prisma.finMovimento.findMany.mock.calls[0][0].where).toEqual({ parcelaId: "p1", tipo: "BAIXA", estorno: { is: null } });
    expect(m.prisma.finCobranca.create.mock.calls[0][0].data).toEqual({ entidadeId: "e1", tituloId: "t1", passo: 7, canal: "EMAIL", feitoPor: "u1" });
    expect(m.enviar.mock.calls[0][0]).toMatchObject({
      apiKey: "re_x",
      from: '"Clínica Vida" <avisos@conecta.com.br>',
      to: "caio@x.com",
      subject: "Conta em aberto: Aluguel sala 3",
      idempotencyKey: "cob1",
    });
    expect(m.enviar.mock.calls[0][0].text).toContain("de R$ 10,00, venceu em 01/12/2026");
    expect(m.enviar.mock.calls[0][0].text).toContain("Clínica Vida · (71) 99999-0000");
  });

  it("com chave Pix, o e-mail leva o código do que falta, sem o nome da conta", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ ...CONTA, entidade: { ...CONTA.entidade, pixChave: "financeiro@vida.com", pixNome: null, clinic: { ...CONTA.entidade.clinic, city: "Salvador" } } });
    await cobrarPorEmail("t1");
    const pix = /Pix copia e cola:\n(\S.*)\n/.exec(m.enviar.mock.calls[0][0].text)![1];
    expect(pix).toContain("540510.005802BR5912Clinica Vida6008Salvador62060502t1");
    expect(pix).not.toMatch(/aluguel/i);
  });

  it("clínica sem WhatsApp assina com o telefone", async () => {
    m.prisma.finTitulo.findFirst.mockResolvedValue({ ...CONTA, entidade: { nome: "Clínica Vida", clinic: { whatsapp: null, phone: "(71) 3333-1234" } } });
    await cobrarPorEmail("t1");
    expect(m.enviar.mock.calls[0][0].text).toContain("Clínica Vida · (71) 3333-1234");
  });

  it("e-mail que não sai desfaz a reserva, para tentar de novo", async () => {
    m.enviar.mockResolvedValue({ success: false, error: "Resend 422: inválido" });
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "O e-mail não saiu (Resend 422: inválido). Tente de novo." });
    expect(m.prisma.finCobranca.delete).toHaveBeenCalledWith({ where: { id: "cob1" } });
  });

  it("sem passo hoje, sem e-mail no contato ou sem e-mail configurado: não reserva nada", async () => {
    m.prisma.finCobranca.findMany.mockResolvedValueOnce([{ passo: 7 }]);
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "Esta conta não tem cobrança para hoje." });
    m.prisma.finTitulo.findFirst.mockResolvedValueOnce({ ...CONTA, contraparte: { telefone: null, email: null } });
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "O contato não tem e-mail: cadastre em Cadastros." });
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "O envio de e-mail não está configurado." });
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("BROADCAST_EMAIL_FROM", "");
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "O envio de e-mail não está configurado." });
    m.prisma.finTitulo.findFirst.mockResolvedValueOnce(null);
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "Conta não encontrada." });
    expect(m.prisma.finCobranca.create).not.toHaveBeenCalled();
  });

  it("quem não cobra não envia; outra pessoa já cobrou este passo", async () => {
    m.resolveFinEntidade.mockResolvedValueOnce({ entidadeId: "e1", userId: "u1", papel: "CONTADOR_LEITURA", escritorioId: null });
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "A cobrança desta empresa é feita pelo escritório." });
    m.prisma.finCobranca.create.mockRejectedValueOnce(erroBanco("P2002"));
    expect(await cobrarPorEmail("t1")).toEqual({ ok: false, error: "Este passo já foi registrado por outra pessoa." });
    expect(m.enviar).not.toHaveBeenCalled();
  });
});
