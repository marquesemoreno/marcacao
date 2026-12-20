import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  hospitalIntegration: { findUnique: vi.fn() },
  clinic: { findUnique: vi.fn() },
  contact: { findUnique: vi.fn() },
  conversation: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  message: { create: vi.fn() },
  procedure: { upsert: vi.fn() },
  clinicProcedure: { upsert: vi.fn() },
  appointment: { create: vi.fn() },
}));
const whatsapp = vi.hoisted(() => ({ sendWhatsAppMessage: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/token-crypto", () => ({ decryptToken: (t: string) => t }));
vi.mock("@/lib/whatsapp", () => ({ ...whatsapp, formatToWhatsAppNumber: (p: string) => `55${p}` }));

import { createBridgeAppointment } from "./hospital-bridge";

const input = { patientName: "Maria Souza", patientPhone: "77999990000", clinicProcedureId: "bridge:c1:12", date: "2026-12-21", timeSlot: "09:00" };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => {
  for (const model of Object.values(db)) for (const fn of Object.values(model)) fn.mockReset();
  db.hospitalIntegration.findUnique.mockResolvedValue({ active: true, apiUrl: "http://ponte.test", apiToken: "t" });
  db.clinic.findUnique.mockResolvedValue({ id: "c1", tradeName: "Clínica", commissionRate: 0 });
  db.contact.findUnique.mockResolvedValue({ id: "ct1" });
  db.conversation.findFirst.mockResolvedValue(null);
  db.conversation.create.mockResolvedValue({ id: "cv1" });
  db.procedure.upsert.mockResolvedValue({ id: "p1" });
  db.clinicProcedure.upsert.mockResolvedValue({ id: "cp1" });
  whatsapp.sendWhatsAppMessage.mockReset().mockResolvedValue({ success: true, skipped: false });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? json({ success: true, numero: 99 })
      : json(String(url).includes("/procedimentos") ? [{ id: 12, codigo: "1", nome: "Consulta", valor: 100 }] : [])));
});

describe("confirmação ao criar pela ponte", () => {
  it("sem notifyPatient marca a consulta e não escreve para o paciente", async () => {
    await createBridgeAppointment("c1", { ...input, notifyPatient: false });
    expect(whatsapp.sendWhatsAppMessage).not.toHaveBeenCalled();
    expect(db.message.create.mock.calls.filter((c) => c[0].data.type !== "INTERNAL_NOTE")).toEqual([]);
    expect(db.appointment.create).toHaveBeenCalledTimes(1);
    expect(db.conversation.create).toHaveBeenCalledTimes(1); // o aviso de "não gravou" precisa de onde aparecer
  });

  it("com notifyPatient envia e registra o resultado real do envio", async () => {
    await createBridgeAppointment("c1", { ...input, notifyPatient: true });
    whatsapp.sendWhatsAppMessage.mockResolvedValue({ success: false, skipped: false });
    await createBridgeAppointment("c1", { ...input, notifyPatient: true });
    const status = db.message.create.mock.calls.filter((c) => c[0].data.type !== "INTERNAL_NOTE").map((c) => c[0].data.status);
    expect(status).toEqual(["DELIVERED", "FAILED"]);
  });
});
