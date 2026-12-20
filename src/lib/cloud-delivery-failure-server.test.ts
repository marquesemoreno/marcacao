import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, emailMock } = vi.hoisted(() => ({
  prismaMock: {
    broadcastRecipient: { findFirst: vi.fn(), update: vi.fn() },
    message: { findUnique: vi.fn(), create: vi.fn() },
    bridgeReminderLog: { findMany: vi.fn(), delete: vi.fn(), update: vi.fn() },
    hospitalIntegration: { updateMany: vi.fn() },
    broadcastCampaign: { updateMany: vi.fn() },
    webhookLog: { findFirst: vi.fn(), create: vi.fn() },
    clinic: { findUnique: vi.fn() },
    receptionTask: { findFirst: vi.fn(), create: vi.fn() },
    bridgeAgendaSnapshot: { findMany: vi.fn() },
  },
  emailMock: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/resend", () => ({ sendEmailViaResend: emailMock }));

import { applyCloudDeliveryFailure } from "./cloud-delivery-failure-server";
import { formatPhone } from "@/lib/format";

const PAYMENT = "131042 Message failed to send because your WhatsApp Business account has unsettled payments.";
const UNDELIVERABLE = "131026 Message Undeliverable.";
const sentAt = new Date("2026-12-01T11:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  for (const model of Object.values(prismaMock)) for (const fn of Object.values(model)) fn.mockResolvedValue(null);
  prismaMock.hospitalIntegration.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.broadcastCampaign.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.bridgeAgendaSnapshot.findMany.mockResolvedValue([]);
  prismaMock.bridgeReminderLog.findMany.mockResolvedValue([]);
  prismaMock.clinic.findUnique.mockResolvedValue({ tradeName: "Urolaser" });
  process.env.HEALTH_ALERT_EMAIL = "alerta@exemplo.com";
  process.env.RESEND_API_KEY = "k";
  process.env.BROADCAST_EMAIL_FROM = "de@exemplo.com";
  emailMock.mockResolvedValue({ success: true });
});

describe("applyCloudDeliveryFailure — disparo", () => {
  it("pagamento pendente: o destinatário volta pra fila", async () => {
    prismaMock.broadcastRecipient.findFirst.mockResolvedValue({ id: "r1" });
    await applyCloudDeliveryFailure("clinic1", "wamid.1", PAYMENT);
    expect(prismaMock.broadcastRecipient.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: expect.objectContaining({ status: "PENDING", sentAt: null }),
    });
  });

  it("número sem WhatsApp: marca falha com o motivo, não volta pra fila", async () => {
    prismaMock.broadcastRecipient.findFirst.mockResolvedValue({ id: "r1" });
    await applyCloudDeliveryFailure("clinic1", "wamid.1", UNDELIVERABLE);
    expect(prismaMock.broadcastRecipient.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: expect.objectContaining({ status: "FAILED", errorMessage: expect.stringMatching(/sem WhatsApp/) }),
    });
    expect(prismaMock.broadcastCampaign.updateMany).not.toHaveBeenCalled();
    expect(emailMock).not.toHaveBeenCalled();
  });
});

describe("applyCloudDeliveryFailure — lembrete de confirmação", () => {
  const reminderMessage = {
    id: "m1",
    conversationId: "conv1",
    createdAt: sentAt,
    senderUserId: null,
    conversation: { contact: { phone: "5577988887777", name: "Contato do Chat" } },
  };

  it("pagamento pendente: apaga o registro do lembrete D-1 (sai de novo depois) e avisa na conversa", async () => {
    prismaMock.message.findUnique.mockResolvedValue(reminderMessage);
    prismaMock.bridgeReminderLog.findMany.mockResolvedValue([{ id: "log1", sentAt, secondSentAt: null }]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", PAYMENT);
    expect(prismaMock.bridgeReminderLog.delete).toHaveBeenCalledWith({ where: { id: "log1" } });
    expect(prismaMock.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ conversationId: "conv1", type: "INTERNAL_NOTE", content: expect.stringMatching(/pagamento pendente/) }),
    });
  });

  it("2º lembrete do dia: só libera o 2º envio, não apaga o D-1", async () => {
    prismaMock.message.findUnique.mockResolvedValue(reminderMessage);
    prismaMock.bridgeReminderLog.findMany.mockResolvedValue([{ id: "log1", sentAt: new Date("2026-11-30T11:00:00Z"), secondSentAt: sentAt }]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", PAYMENT);
    expect(prismaMock.bridgeReminderLog.delete).not.toHaveBeenCalled();
    expect(prismaMock.bridgeReminderLog.update).toHaveBeenCalledWith({ where: { id: "log1" }, data: { secondSentAt: null } });
  });

  it("número sem WhatsApp: mantém o registro (não reenvia) e explica na conversa", async () => {
    prismaMock.message.findUnique.mockResolvedValue(reminderMessage);
    prismaMock.bridgeReminderLog.findMany.mockResolvedValue([{ id: "log1", sentAt, secondSentAt: null }]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.bridgeReminderLog.delete).not.toHaveBeenCalled();
    expect(prismaMock.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "INTERNAL_NOTE", content: expect.stringMatching(/sem WhatsApp/) }),
    });
  });

  it("mensagem da atendente (não é lembrete): não mexe em lembrete nenhum", async () => {
    prismaMock.message.findUnique.mockResolvedValue({ ...reminderMessage, senderUserId: "u1" });
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.bridgeReminderLog.findMany).not.toHaveBeenCalled();
    expect(prismaMock.message.create).not.toHaveBeenCalled();
  });
});

describe("applyCloudDeliveryFailure — tarefa Ligar para confirmar", () => {
  beforeEach(() => {
    prismaMock.message.findUnique.mockResolvedValue({
      id: "m1",
      conversationId: "conv1",
      createdAt: sentAt,
      senderUserId: null,
      conversation: { contact: { phone: "5577988887777", name: "Contato do Chat" } },
    });
    prismaMock.bridgeReminderLog.findMany.mockResolvedValue([{ id: "log1", bridgeNumero: 42, sentAt, secondSentAt: null }]);
  });

  it("número sem WhatsApp: cria a tarefa para hoje com paciente, telefone, data, hora e médico da agenda", async () => {
    prismaMock.bridgeAgendaSnapshot.findMany.mockResolvedValue([
      { date: "2026-12-02", items: [{ numero: 41, paciente: "Outro" }, { numero: 42, paciente: "Maria Teste", hora: "09:30", medico: "Dr. João" }] },
    ]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.bridgeAgendaSnapshot.findMany.mock.calls[0][0].where.clinicId).toBe("clinic1");
    const { data } = prismaMock.receptionTask.create.mock.calls[0][0];
    expect(data).toMatchObject({ clinicId: "clinic1", conversationId: "conv1", source: "Lembrete não entregue", dueAt: expect.any(Date) });
    expect(data.text).toBe(`📞 Ligar para confirmar: Maria Teste, ${formatPhone("5577988887777")}, consulta em 02/12 às 09:30 com Dr. João. O lembrete não chegou no WhatsApp; confira o telefone no cadastro.`);
  });

  it("sem cópia da agenda: cria com o nome do contato, sem inventar horário", async () => {
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    const { text } = prismaMock.receptionTask.create.mock.calls[0][0].data;
    expect(text).toContain(`Contato do Chat, ${formatPhone("5577988887777")}. O lembrete`);
  });

  it("agendamento com nome e médico enormes: o texto cabe no limite da tarefa", async () => {
    prismaMock.bridgeAgendaSnapshot.findMany.mockResolvedValue([{ date: "2026-12-02", items: [{ numero: 42, paciente: "A".repeat(300), hora: null, medico: "B".repeat(300) }] }]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.receptionTask.create.mock.calls[0][0].data.text.length).toBeLessThanOrEqual(300);
  });

  it("família no mesmo telefone: a tarefa é do paciente daquele lembrete", async () => {
    prismaMock.bridgeReminderLog.findMany.mockResolvedValue([
      { id: "log0", bridgeNumero: 41, sentAt: new Date(sentAt.getTime() - 5 * 60_000), secondSentAt: null },
      { id: "log1", bridgeNumero: 42, sentAt: new Date(sentAt.getTime() + 300), secondSentAt: null },
    ]);
    prismaMock.bridgeAgendaSnapshot.findMany.mockResolvedValue([
      { date: "2026-12-02", items: [{ numero: 41, paciente: "Pai Teste", hora: "08:00" }, { numero: 42, paciente: "Filho Teste", hora: "09:00" }] },
    ]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.receptionTask.create.mock.calls[0][0].data.text).toContain("Filho Teste");
  });

  it("a Meta repete o aviso: não duplica a tarefa", async () => {
    prismaMock.receptionTask.findFirst.mockResolvedValue({ id: "t1" });
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.receptionTask.create).not.toHaveBeenCalled();
  });

  it("pagamento pendente: o lembrete sai de novo depois, então não cria tarefa", async () => {
    await applyCloudDeliveryFailure("clinic1", "wamid.2", PAYMENT);
    expect(prismaMock.receptionTask.create).not.toHaveBeenCalled();
  });

  it("recusa que não é de lembrete: não cria tarefa", async () => {
    prismaMock.bridgeReminderLog.findMany.mockResolvedValue([]);
    await applyCloudDeliveryFailure("clinic1", "wamid.2", UNDELIVERABLE);
    expect(prismaMock.receptionTask.create).not.toHaveBeenCalled();
  });
});

describe("applyCloudDeliveryFailure — erro da conta", () => {
  it("pausa lembretes e campanhas da clínica e manda UM e-mail de alerta", async () => {
    await applyCloudDeliveryFailure("clinic1", "wamid.3", PAYMENT);
    expect(prismaMock.hospitalIntegration.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ clinicId: "clinic1" }),
      data: { remindersPausedUntil: expect.any(Date) },
    });
    expect(prismaMock.broadcastCampaign.updateMany).toHaveBeenCalledWith({
      where: { clinicId: "clinic1", channel: "WHATSAPP", status: "RUNNING" },
      data: { status: "PAUSED" },
    });
    expect(emailMock).toHaveBeenCalledTimes(1);
    expect(emailMock.mock.calls[0][0].subject).toMatch(/Urolaser/);
    expect(emailMock.mock.calls[0][0].text).toMatch(/pagamento pendente/);
    expect(prismaMock.webhookLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ event: "whatsapp_cloud.account_block" }),
    });
  });

  it("já alertado nas últimas 12 h: não manda e-mail de novo", async () => {
    prismaMock.webhookLog.findFirst.mockResolvedValue({ id: "l1" });
    await applyCloudDeliveryFailure("clinic1", "wamid.3", PAYMENT);
    expect(emailMock).not.toHaveBeenCalled();
    expect(prismaMock.broadcastCampaign.updateMany).toHaveBeenCalled();
  });
});
