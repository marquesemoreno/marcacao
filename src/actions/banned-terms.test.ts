import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  aiAttendantConfig: { findUnique: vi.fn(), upsert: vi.fn() },
  user: { findUnique: vi.fn() },
}));
const session = vi.hoisted(() => ({ requireClinicManager: vi.fn(), requireClinicSession: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => session);

import { getBannedTermsSetting, setBannedTerms } from "./banned-terms";

beforeEach(() => {
  vi.clearAllMocks();
  session.requireClinicManager.mockResolvedValue({ clinicId: "clinic-a", userId: "u1" });
  session.requireClinicSession.mockResolvedValue({ clinicId: "clinic-a", userId: "u1" });
  db.user.findUnique.mockResolvedValue({ isManager: true });
  db.aiAttendantConfig.findUnique.mockResolvedValue({ bannedTerms: ["barato"] });
});

describe("termos que a clínica não quer", () => {
  it("lê a lista da clínica da sessão", async () => {
    expect(await getBannedTermsSetting()).toEqual({ terms: ["barato"], canEdit: true });
    expect(db.aiAttendantConfig.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { clinicId: "clinic-a" } }));
  });

  it("salva a lista limpa na clínica da sessão, sem ligar o atendente", async () => {
    await setBannedTerms("barato\npromoção, barato");
    expect(db.aiAttendantConfig.upsert).toHaveBeenCalledWith({
      where: { clinicId: "clinic-a" },
      update: { bannedTerms: ["barato", "promoção"] },
      create: { clinicId: "clinic-a", instructions: "", bannedTerms: ["barato", "promoção"] },
    });
  });

  it("só a gestão salva", async () => {
    session.requireClinicManager.mockRejectedValue(new Error("Não autorizado"));
    await expect(setBannedTerms("barato")).rejects.toThrow("Não autorizado");
    expect(db.aiAttendantConfig.upsert).not.toHaveBeenCalled();
  });

  it("texto gigante não passa", async () => {
    await expect(setBannedTerms("x".repeat(5000))).rejects.toThrow();
    expect(db.aiAttendantConfig.upsert).not.toHaveBeenCalled();
  });
});
