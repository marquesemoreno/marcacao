import { beforeEach, describe, expect, it, vi } from "vitest";

/** Auditoria de segurança 16/11/2026 (C1): o agendamento público não pode gravar no
 * sistema da clínica (ponte Firebird) nem em clínica fora do marketplace; quem agenda pelo
 * painel só agenda na própria clínica. */
const db = vi.hoisted(() => ({
  clinicProcedure: { findUnique: vi.fn() },
  appointment: { create: vi.fn(), count: vi.fn() },
  affiliate: { findUnique: vi.fn() },
}));
const session = vi.hoisted(() => ({ getClinicSessionOrNull: vi.fn(), requireAdminSession: vi.fn() }));
const bridge = vi.hoisted(() => ({ createBridgeAppointment: vi.fn() }));
const whatsapp = vi.hoisted(() => ({ sendAppointmentConfirmation: vi.fn() }));
const ip = vi.hoisted(() => ({ value: "203.0.113.1" }));

process.env.NEXTAUTH_SECRET ??= "segredo-de-teste";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => session);
vi.mock("@/lib/whatsapp", () => whatsapp);
vi.mock("@/lib/serialize", () => ({ toPlainAppointment: (a: unknown) => a }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: (name: string) => (name === "x-forwarded-for" ? ip.value : null) }),
}));
vi.mock("@/lib/hospital-bridge", () => ({
  isBridgeId: (id: string) => id.startsWith("bridge:"),
  getBridgeClinicId: (id: string) => id.slice("bridge:".length).split(":")[0],
  createBridgeAppointment: bridge.createBridgeAppointment,
}));

import { createAppointment, createClinicAppointment } from "./appointments";
import { NoticeError } from "@/lib/notice";

const base = { patientName: "Maria Souza", patientPhone: "77999990000", date: "2026-12-01" };
const listed = { id: "cp1", clinicId: "clinic-a", clinic: { active: true, listedInMarketplace: true } };
let ipSeq = 0;

beforeEach(() => {
  for (const model of Object.values(db)) for (const fn of Object.values(model)) fn.mockReset();
  for (const fn of [...Object.values(session), ...Object.values(bridge), ...Object.values(whatsapp)]) fn.mockReset();
  db.appointment.count.mockResolvedValue(0);
  db.appointment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "a1", ...data, clinicProcedure: { clinic: { name: "C", cnpj: "segredo" }, procedure: {} } }));
  db.clinicProcedure.findUnique.mockResolvedValue(listed);
  session.getClinicSessionOrNull.mockResolvedValue({ clinicId: "clinic-a", userId: "u1" });
  bridge.createBridgeAppointment.mockResolvedValue({ id: "bridge-appt" });
  ip.value = `203.0.113.${++ipSeq}`; // cada teste é um visitante novo
  process.env.MARKETPLACE_ENABLED = "1"; // os testes abaixo cobrem o marketplace ligado
});

describe("createAppointment (público, sem login)", () => {
  it("com o marketplace desligado (padrão desde dez/2026), recusa sem tocar no banco", async () => {
    delete process.env.MARKETPLACE_ENABLED;
    await expect(createAppointment({ ...base, clinicProcedureId: "cp1" })).rejects.toThrow();
    expect(db.clinicProcedure.findUnique).not.toHaveBeenCalled();
    expect(db.appointment.create).not.toHaveBeenCalled();
  });

  it("recusa id da ponte: nunca grava no sistema da clínica", async () => {
    await expect(createAppointment({ ...base, clinicProcedureId: "bridge:clinic-a:12" })).rejects.toThrow();
    expect(bridge.createBridgeAppointment).not.toHaveBeenCalled();
    expect(db.appointment.create).not.toHaveBeenCalled();
  });

  it("recusa clínica fora do marketplace ou inativa", async () => {
    db.clinicProcedure.findUnique.mockResolvedValue({ ...listed, clinic: { active: true, listedInMarketplace: false } });
    await expect(createAppointment({ ...base, clinicProcedureId: "cp1" })).rejects.toThrow();
    db.clinicProcedure.findUnique.mockResolvedValue({ ...listed, clinic: { active: false, listedInMarketplace: true } });
    await expect(createAppointment({ ...base, clinicProcedureId: "cp1" })).rejects.toThrow();
    db.clinicProcedure.findUnique.mockResolvedValue(null);
    await expect(createAppointment({ ...base, clinicProcedureId: "nao-existe" })).rejects.toThrow();
    expect(db.appointment.create).not.toHaveBeenCalled();
    expect(whatsapp.sendAppointmentConfirmation).not.toHaveBeenCalled();
  });

  it("cria no catálogo de clínica listada e envia a confirmação", async () => {
    const a = await createAppointment({ ...base, clinicProcedureId: "cp1", notes: "manhã" });
    expect(a.id).toBe("a1");
    expect(db.appointment.create.mock.calls[0][0].data).toMatchObject({ clinicProcedureId: "cp1", patientPhone: "77999990000", notes: "manhã" });
    expect(whatsapp.sendAppointmentConfirmation).toHaveBeenCalledTimes(1);
    // O visitante recebe o link assinado da guia (M11) e a clínica sem os campos internos (M12).
    expect(a.guideId).toMatch(/^a1\.[A-Za-z0-9_-]{22}$/);
    expect(a.clinicProcedure.clinic).toMatchObject({ name: "C", cnpj: "" });
  });

  it("recusa nome ou observação longos demais (texto vai na mensagem de WhatsApp)", async () => {
    await expect(createAppointment({ ...base, patientName: `Maria ${"x".repeat(200)}`, clinicProcedureId: "cp1" })).rejects.toThrow();
    await expect(createAppointment({ ...base, clinicProcedureId: "cp1", notes: "x".repeat(1200) })).rejects.toThrow();
    expect(db.appointment.create).not.toHaveBeenCalled();
  });

  it("limita pedidos seguidos para o mesmo telefone", async () => {
    db.appointment.count.mockResolvedValue(3);
    await expect(createAppointment({ ...base, clinicProcedureId: "cp1" })).rejects.toThrow(/muitos/i);
    expect(db.appointment.create).not.toHaveBeenCalled();
  });

  it("limita pedidos seguidos do mesmo visitante", async () => {
    for (let i = 0; i < 5; i++) await createAppointment({ ...base, patientPhone: `7799999000${i}`, clinicProcedureId: "cp1" });
    await expect(createAppointment({ ...base, patientPhone: "77999990009", clinicProcedureId: "cp1" })).rejects.toThrow(/muitos/i);
    expect(db.appointment.create).toHaveBeenCalledTimes(5);
  });
});

describe("createClinicAppointment (painel)", () => {
  const otherClinic = { ok: false, error: "Procedimento não encontrado nesta clínica." };

  it("devolve como valor o motivo da recusa (o Next esconde o texto da exceção)", async () => {
    bridge.createBridgeAppointment.mockRejectedValue(new NoticeError("Horário ocupado."));
    const r = await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-a:12" });
    expect(r).toEqual({ ok: false, error: "Horário ocupado." });
  });

  it("erro inesperado continua exceção, sem vazar o texto para a tela", async () => {
    bridge.createBridgeAppointment.mockRejectedValue(new Error("senha do banco"));
    await expect(createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-a:12" })).rejects.toThrow();
  });

  it("sem sessão de clínica nem de admin, recusa", async () => {
    session.getClinicSessionOrNull.mockResolvedValue(null);
    session.requireAdminSession.mockRejectedValue(new Error("Não autorizado"));
    await expect(createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-a:12" })).rejects.toThrow("Não autorizado");
    expect(bridge.createBridgeAppointment).not.toHaveBeenCalled();
  });

  it("grava na ponte da clínica da sessão", async () => {
    const r = await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-a:12", medicoId: "7" });
    expect(r).toEqual({ ok: true, data: { id: "bridge-appt" } });
    expect(bridge.createBridgeAppointment).toHaveBeenCalledWith("clinic-a", expect.objectContaining({ clinicProcedureId: "bridge:clinic-a:12", medicoId: "7" }));
  });

  // Desde 07/11 o paciente recebia duas confirmações: a da ponte e a que a tela manda.
  it("pela clínica, a ponte não confirma ao paciente: quem manda é a tela", async () => {
    await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-a:12", sendToPatient: true });
    expect(bridge.createBridgeAppointment).toHaveBeenCalledWith("clinic-a", expect.objectContaining({ notifyPatient: false }));
  });

  it("pelo admin a ponte confirma, a não ser que a opção esteja desmarcada", async () => {
    session.getClinicSessionOrNull.mockResolvedValue(null);
    session.requireAdminSession.mockResolvedValue({ userId: "admin" });
    await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-b:3" });
    await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-b:3", sendToPatient: false });
    expect(bridge.createBridgeAppointment.mock.calls.map((c) => c[1].notifyPatient)).toEqual([true, false]);
  });

  it("recusa id da ponte de outra clínica", async () => {
    expect(await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-b:12" })).toEqual(otherClinic);
    expect(bridge.createBridgeAppointment).not.toHaveBeenCalled();
  });

  it("recusa procedimento do catálogo de outra clínica", async () => {
    db.clinicProcedure.findUnique.mockResolvedValue({ ...listed, clinicId: "clinic-b" });
    expect(await createClinicAppointment({ ...base, clinicProcedureId: "cp1" })).toEqual(otherClinic);
    expect(db.appointment.create).not.toHaveBeenCalled();
  });

  it("clínica fora do marketplace agenda no próprio catálogo", async () => {
    db.clinicProcedure.findUnique.mockResolvedValue({ ...listed, clinic: { active: true, listedInMarketplace: false } });
    const r = await createClinicAppointment({ ...base, clinicProcedureId: "cp1" });
    expect(r).toMatchObject({ ok: true, data: { id: "a1" } });
  });

  it("admin agenda na clínica dona do procedimento", async () => {
    session.getClinicSessionOrNull.mockResolvedValue(null);
    session.requireAdminSession.mockResolvedValue({ userId: "admin" });
    await createClinicAppointment({ ...base, clinicProcedureId: "bridge:clinic-b:3" });
    expect(bridge.createBridgeAppointment).toHaveBeenCalledWith("clinic-b", expect.anything());
  });
});
