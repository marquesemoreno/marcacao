import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ clinicClosure: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() } }));
const session = vi.hoisted(() => ({ requireClinicManager: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => session);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/agenda-ui", () => ({ todayInBahia: () => "2026-12-08" }));

import { addClinicClosure, removeClinicClosure } from "./clinic-closures";

const form = (date: string, label = "") => {
  const f = new FormData();
  f.set("date", date);
  f.set("label", label);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  session.requireClinicManager.mockResolvedValue({ clinicId: "clinic-a", userId: "u1" });
});

describe("dias fechados", () => {
  it("cadastra na clínica da sessão", async () => {
    await addClinicClosure(form("2027-02-16", "Carnaval"));
    expect(db.clinicClosure.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: { clinicId: "clinic-a", date: new Date("2027-02-16T00:00:00Z"), label: "Carnaval" } }),
    );
  });

  it("data inválida não grava", async () => {
    await expect(addClinicClosure(form("2026-12-01"))).rejects.toThrow();
    expect(db.clinicClosure.upsert).not.toHaveBeenCalled();
  });

  it("apagar só mexe na clínica da sessão", async () => {
    await removeClinicClosure("closure-de-outra-clinica");
    expect(db.clinicClosure.deleteMany).toHaveBeenCalledWith({ where: { id: "closure-de-outra-clinica", clinicId: "clinic-a" } });
  });

  it("recepção (sem gestão) não mexe", async () => {
    session.requireClinicManager.mockRejectedValue(new Error("Acesso restrito à gestão da clínica"));
    await expect(addClinicClosure(form("2027-02-16"))).rejects.toThrow("gestão");
    expect(db.clinicClosure.upsert).not.toHaveBeenCalled();
  });
});
