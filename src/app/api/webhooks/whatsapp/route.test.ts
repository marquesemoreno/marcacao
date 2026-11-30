import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, sendMock } = vi.hoisted(() => ({
  prismaMock: {
    whatsappInstance: { findUnique: vi.fn() },
    webhookLog: { create: vi.fn() },
    message: { findUnique: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
    contact: { upsert: vi.fn() },
    conversation: { findFirst: vi.fn(), update: vi.fn() },
    clinic: { findUnique: vi.fn() },
    broadcastRecipient: { findMany: vi.fn() },
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  sendMock: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/supabase-server", () => ({ notifyInboxRealtime: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/broadcast-chat-mirror-server", () => ({ mirrorCampaignMessageOnReply: vi.fn() }));
vi.mock("@/lib/patient-intent-server", () => ({ classifyAndStorePatientIntent: vi.fn() }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: vi.fn() }));
vi.mock("@/lib/whatsapp", async (orig) => ({ ...(await orig<typeof import("@/lib/whatsapp")>()), sendWhatsAppMessage: sendMock }));

import { POST } from "./route";

/** Mensagem de texto recebida pela instância exclusiva da clínica, no formato da Evolution. */
const upsertBody = {
  event: "messages.upsert",
  instance: "clinica-teste",
  data: {
    key: { remoteJid: "5577988887777@s.whatsapp.net", fromMe: false, id: "KEY1" },
    pushName: "Maria",
    message: { conversation: "Oi, quero marcar" },
  },
};

const evolutionRequest = (body: unknown, token?: string) =>
  new Request("https://exemplo.com.br/api/webhooks/whatsapp", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { "x-webhook-token": token } : {}) },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.WHATSAPP_WEBHOOK_SECRET;
  delete process.env.WHATSAPP_WEBHOOK_ENFORCE;
  prismaMock.whatsappInstance.findUnique.mockResolvedValue({
    clinicId: "clinic1",
    apiUrl: "https://evolution.exemplo",
    apiKey: "k",
    instanceName: "clinica-teste",
  });
  prismaMock.webhookLog.create.mockResolvedValue({});
  prismaMock.message.findUnique.mockResolvedValue(null);
});

describe("POST /api/webhooks/whatsapp (Evolution)", () => {
  it("reenvio de mensagem já gravada responde 200 sem gravar nem rodar a automação de novo", async () => {
    prismaMock.message.findUnique.mockResolvedValue({ id: "msg1" });
    const res = await POST(evolutionRequest(upsertBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, status: "duplicate" });
    expect(prismaMock.contact.upsert).not.toHaveBeenCalled();
    expect(prismaMock.message.create).not.toHaveBeenCalled();
  });

  it("registra a chegada de mensagem só com instância, token e resultado (nada do paciente)", async () => {
    prismaMock.message.findUnique.mockResolvedValue({ id: "msg1" });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await POST(evolutionRequest(upsertBody));
    const line = log.mock.calls.map((c) => c.join(" ")).find((l) => l.includes("wa_webhook"));
    expect(line).toBeDefined();
    expect(JSON.parse(line!)).toEqual({
      event: "wa_webhook",
      instance: "clinica-teste",
      kind: "messages.upsert",
      token: "open",
      jid: "pn",
      fromMe: false,
      delaySec: null,
      http: 200,
      result: "duplicate",
    });
    expect(line).not.toContain("5577988887777");
    expect(line).not.toContain("Maria");
    log.mockRestore();
  });

  describe("segredo do webhook", () => {
    beforeEach(() => {
      process.env.WHATSAPP_WEBHOOK_SECRET = "s3gredo";
      prismaMock.message.findUnique.mockResolvedValue({ id: "msg1" });
    });

    it("preparo: com segredo e sem a trava, mensagem sem cabeçalho ainda é aceita e avisa só a instância", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const res = await POST(evolutionRequest(upsertBody));
      expect(res.status).toBe(200);
      const logged = warn.mock.calls.flat().join(" ");
      expect(logged).toContain("clinica-teste");
      expect(logged).not.toContain("5577988887777");
      expect(logged).not.toContain("Maria");
      warn.mockRestore();
    });

    it("trava ligada: mensagem sem cabeçalho ou com token errado é recusada com 401", async () => {
      process.env.WHATSAPP_WEBHOOK_ENFORCE = "1";
      expect((await POST(evolutionRequest(upsertBody))).status).toBe(401);
      expect((await POST(evolutionRequest(upsertBody, "errado"))).status).toBe(401);
      expect(prismaMock.message.findUnique).not.toHaveBeenCalled();
    });

    it("trava ligada: mensagem com o token certo passa", async () => {
      process.env.WHATSAPP_WEBHOOK_ENFORCE = "1";
      const res = await POST(evolutionRequest(upsertBody, "s3gredo"));
      expect(res.status).toBe(200);
    });
  });

  describe("mensagem que chega com horas de atraso (fila descarregada)", () => {
    const conversation = {
      id: "conv1",
      clinicId: "clinic1",
      status: "OPEN",
      lastMessageAt: new Date(),
      tags: [],
      aiEnabled: true,
      aiConsentStatus: "ACCEPTED",
      marcadorId: null,
    };
    beforeEach(() => {
      prismaMock.contact.upsert.mockResolvedValue({ id: "contact1", phone: "5577988887777", name: "Maria" });
      prismaMock.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prismaMock));
      prismaMock.conversation.findFirst.mockResolvedValue(conversation);
      prismaMock.broadcastRecipient.findMany.mockResolvedValue([]);
      prismaMock.message.create.mockResolvedValue({});
      prismaMock.conversation.update.mockResolvedValue({});
      prismaMock.clinic.findUnique.mockResolvedValue({ tradeName: "Clínica", welcomeMessageEnabled: true, welcomeMessageText: "Olá!" });
      sendMock.mockResolvedValue({ success: true });
    });

    const lateBody = (hoursAgo: number) => ({
      ...upsertBody,
      data: { ...upsertBody.data, messageTimestamp: Math.floor(Date.now() / 1000) - hoursAgo * 3600 },
    });

    it("grava a mensagem do paciente, deixa nota para a equipe e não responde nada sozinho", async () => {
      const res = await POST(evolutionRequest(lateBody(14)));
      expect(await res.json()).toMatchObject({ ok: true, status: "late_delivery" });
      expect(prismaMock.message.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ conversationId: "conv1", direction: "INBOUND", content: "Oi, quero marcar" }),
      });
      expect(prismaMock.message.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "INTERNAL_NOTE", content: expect.stringContaining("14 horas de atraso") }),
      });
      expect(sendMock).not.toHaveBeenCalled();
      expect(prismaMock.clinic.findUnique).not.toHaveBeenCalled();
    });

    it("mensagem de 1 h atrás segue o fluxo normal (sem nota de atraso)", async () => {
      prismaMock.message.findFirst.mockResolvedValue(null);
      await POST(evolutionRequest(lateBody(1))).catch(() => null);
      const notes = prismaMock.message.create.mock.calls.filter((c) => c[0].data.type === "INTERNAL_NOTE");
      expect(notes).toEqual([]);
      expect(prismaMock.clinic.findUnique).toHaveBeenCalled();
    });
  });

  it("erro inesperado responde 500 (quem mandou reenvia) e fica registrado no WebhookLog como FAILED", async () => {
    prismaMock.whatsappInstance.findUnique.mockRejectedValue(new Error("Can't reach database server"));
    const res = await POST(evolutionRequest(upsertBody));
    expect(res.status).toBe(500);
    expect(prismaMock.webhookLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "FAILED", responseCode: 500 }),
    });
  });
});
