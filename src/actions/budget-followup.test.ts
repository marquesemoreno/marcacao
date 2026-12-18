import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: { conversation: { findFirst: vi.fn() }, finEntidade: { findUnique: vi.fn() } },
  requireClinicSession: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireClinicSession: m.requireClinicSession, requireClinicPermission: vi.fn() }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: vi.fn() }));
vi.mock("@/actions/inbox", () => ({ sendMessage: vi.fn() }));

import { createBudgetPix } from "./budget-followup";

beforeEach(() => {
  vi.resetAllMocks();
  m.requireClinicSession.mockResolvedValue({ clinicId: "c1", userId: "u1" });
  m.prisma.conversation.findFirst.mockResolvedValue({ id: "conv1" });
  m.prisma.finEntidade.findUnique.mockResolvedValue({ nome: "Clínica Um", pixChave: "pix@clinica.com", pixNome: null, clinic: { city: "Salvador" } });
});

describe("createBudgetPix", () => {
  it("gera com a chave da clínica do login e o valor pedido, sem dado do paciente", async () => {
    const r = await createBudgetPix("conv1", 15000);
    expect(r).toMatchObject({ ok: true });
    const code = r.ok ? r.code : "";
    expect(code).toContain("pix@clinica.com");
    expect(code).toContain("5406150.00");
    expect(code).toContain("Clinica Um");
    expect(m.prisma.conversation.findFirst.mock.calls[0][0].where).toEqual({ id: "conv1", clinicId: "c1" });
    expect(m.prisma.finEntidade.findUnique.mock.calls[0][0].where).toEqual({ clinicId: "c1" });
  });

  it("recusa conversa de outra clínica sem ler a chave", async () => {
    m.prisma.conversation.findFirst.mockResolvedValue(null);
    expect(await createBudgetPix("outra", 15000)).toEqual({ ok: false, error: "Conversa não encontrada." });
    expect(m.prisma.finEntidade.findUnique).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, NaN, 10_000_001])("recusa o valor %s", async (v) => {
    expect((await createBudgetPix("conv1", v)).ok).toBe(false);
  });

  it("sem chave ou sem financeiro, diz onde cadastrar", async () => {
    m.prisma.finEntidade.findUnique.mockResolvedValueOnce(null);
    const r = await createBudgetPix("conv1", 15000);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Financeiro › Cadastros") });
  });
});
