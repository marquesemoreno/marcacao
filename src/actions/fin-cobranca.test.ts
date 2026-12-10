import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/** Régua de cobrança (fatia 1): registrar o passo cobrado pelo WhatsApp ou pulado. */

const m = vi.hoisted(() => ({
  prisma: { finTitulo: { findFirst: vi.fn() }, finCobranca: { create: vi.fn() } },
  resolveFinEntidade: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { registrarCobranca } from "./fin-cobranca";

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
