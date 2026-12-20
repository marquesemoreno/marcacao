import { beforeEach, describe, expect, it, vi } from "vitest";
import { NoticeError } from "@/lib/notice";

const db = vi.hoisted(() => ({ conversation: { findUnique: vi.fn() }, contact: { findFirst: vi.fn() } }));
const inbox = vi.hoisted(() => ({ createContact: vi.fn(), sendMessage: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => ({ requireClinicSession: vi.fn(async () => ({ clinicId: "clinic-a", userId: "u1" })) }));
vi.mock("@/lib/whatsapp", () => ({ formatToWhatsAppNumber: (p: string) => `55${p}`, toggleNinthDigit: () => null }));
vi.mock("@/actions/inbox", () => inbox);

import { sendBookingConfirmation, sendBookingConfirmationToPhone } from "./booking-confirmation";

const data = { patientName: "Maria", procedure: "Consulta", date: "2026-12-21", time: "09:00" };
const clinic = { tradeName: "C", address: null, neighborhood: null, city: null };

beforeEach(() => {
  vi.clearAllMocks();
  db.conversation.findUnique.mockResolvedValue({ clinicId: "clinic-a", clinic });
});

describe("confirmação do agendamento", () => {
  it("devolve o motivo quando o WhatsApp não deixa enviar", async () => {
    inbox.sendMessage.mockRejectedValue(new NoticeError("O paciente não escreve há mais de 24 h."));
    expect(await sendBookingConfirmation("c1", data)).toEqual({ ok: false, error: "O paciente não escreve há mais de 24 h." });
  });
  it("pela Agenda, devolve o motivo do telefone inválido e não envia", async () => {
    db.contact.findFirst.mockResolvedValue(null);
    inbox.createContact.mockRejectedValue(new NoticeError("Telefone inválido."));
    expect(await sendBookingConfirmationToPhone("123", data)).toEqual({ ok: false, error: "Telefone inválido." });
    expect(inbox.sendMessage).not.toHaveBeenCalled();
  });
  it("não envia em conversa de outra clínica", async () => {
    db.conversation.findUnique.mockResolvedValue({ clinicId: "clinic-b", clinic });
    expect(await sendBookingConfirmation("c1", data)).toEqual({ ok: false, error: "Conversa não encontrada" });
    expect(inbox.sendMessage).not.toHaveBeenCalled();
  });
  it("só a Urolaser leva o aviso de retorno e pagamento", async () => {
    await sendBookingConfirmation("c1", data);
    expect(inbox.sendMessage.mock.calls[0][1]).not.toContain("30 dias");
    db.conversation.findUnique.mockResolvedValue({ clinicId: "clinic-a", clinic: { ...clinic, tradeName: "Urolaser - Clínica de Urologia" } });
    await sendBookingConfirmation("c1", data);
    expect(inbox.sendMessage.mock.calls[1][1]).toContain("30 dias para retorno");
  });
  it("erro inesperado continua exceção", async () => {
    inbox.sendMessage.mockRejectedValue(new Error("banco"));
    await expect(sendBookingConfirmation("c1", data)).rejects.toThrow();
  });
});
