import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  conversation: { findUnique: vi.fn() },
  message: { findFirst: vi.fn(), create: vi.fn() },
  auditLog: { findFirst: vi.fn(), findMany: vi.fn() },
}));
const send = vi.hoisted(() => vi.fn());
const audit = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/whatsapp", () => ({ sendWhatsAppMessage: send }));
vi.mock("@/lib/audit-server", () => ({ recordAudit: audit }));
vi.mock("@/lib/clinic-closures-server", () => ({ getClinicClosedDays: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/after-hours-booking", async (original) => ({
  ...(await original<typeof import("@/lib/after-hours-booking")>()),
  isClinicOpenAt: () => false,
}));

import { replyAfterHoursBooking } from "./after-hours-booking-server";

const request = { procedure: "Vasectomia", doctorName: "Dr. João", period: "MORNING", preferredDates: "sexta" };

beforeEach(() => {
  vi.clearAllMocks();
  db.conversation.findUnique.mockResolvedValue({
    clinicId: "c1",
    channel: "WHATSAPP",
    aiEnabled: false,
    contact: { name: "Ana", phone: "5511999990000" },
    clinic: { afterHoursBookingEnabled: true, bookingAssistEnabled: false, businessHours: null },
  });
  db.message.findFirst.mockResolvedValue(null);
  db.auditLog.findFirst.mockResolvedValue(null);
  db.auditLog.findMany.mockResolvedValue([]);
  send.mockResolvedValue({ success: true });
});

describe("replyAfterHoursBooking", () => {
  it("a auditoria não guarda o que o paciente pediu", async () => {
    await replyAfterHoursBooking("conv1", request);
    expect(send).toHaveBeenCalledTimes(1);
    const after = audit.mock.calls[0][0].after;
    expect(after.step).toBe("done");
    expect(JSON.stringify(after)).not.toMatch(/Vasectomia|João|sexta/);
  });

  it("o mesmo pedido não é confirmado duas vezes; pedido diferente é", async () => {
    await replyAfterHoursBooking("conv1", request);
    const after = audit.mock.calls[0][0].after as Record<string, unknown>;
    db.auditLog.findMany.mockResolvedValue([{ changes: Object.fromEntries(Object.entries(after).map(([k, to]) => [k, { from: null, to }])) }]);
    await replyAfterHoursBooking("conv1", request);
    expect(send).toHaveBeenCalledTimes(1);
    await replyAfterHoursBooking("conv1", { ...request, preferredDates: "segunda" });
    expect(send).toHaveBeenCalledTimes(2);
  });

  const asked = (step: string, minutesAgo: number) => ({
    changes: { step: { from: null, to: step }, summaryHash: { from: null, to: "x" } },
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  });
  const semQuando = { ...request, period: "ANY", preferredDates: null };

  it("não repete a mesma pergunta em menos de 1 hora; depois disso, sim", async () => {
    db.auditLog.findMany.mockResolvedValue([asked("QUANDO", 59)]);
    await replyAfterHoursBooking("conv1", semQuando);
    expect(send).not.toHaveBeenCalled();
    db.auditLog.findMany.mockResolvedValue([asked("QUANDO", 61)]);
    await replyAfterHoursBooking("conv1", semQuando);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a conversa segue: a pergunta seguinte e a confirmação saem na hora", async () => {
    db.auditLog.findMany.mockResolvedValue([asked("O_QUE", 1)]);
    await replyAfterHoursBooking("conv1", semQuando);
    db.auditLog.findMany.mockResolvedValue([asked("O_QUE", 2), asked("QUANDO", 1)]);
    await replyAfterHoursBooking("conv1", request);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("registra antes de enviar, para duas mensagens seguidas não gerarem dois avisos", async () => {
    await replyAfterHoursBooking("conv1", semQuando);
    expect(audit.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]);
  });
});
