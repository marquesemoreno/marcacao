import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, sendMock } = vi.hoisted(() => ({
  prismaMock: {
    whatsappInstance: { findUnique: vi.fn() },
    webhookLog: { create: vi.fn() },
    message: { findUnique: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
    contact: { upsert: vi.fn() },
    conversation: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    clinic: { findUnique: vi.fn() },
    broadcastRecipient: { findMany: vi.fn() },
    aiInteractionLog: { create: vi.fn() },
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  sendMock: vi.fn(),
}));
const { aiMock } = vi.hoisted(() => ({
  aiMock: { getAiAttendantConfig: vi.fn(), generateAiReply: vi.fn() },
}));
vi.mock("@/lib/ai-attendant", async (orig) => ({ ...(await orig<typeof import("@/lib/ai-attendant")>()), ...aiMock }));
vi.mock("@/lib/msp-lead-outreach", () => ({ isKnownMspLeadPhone: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/ai-lead-outreach", () => ({ isKnownPartnerLeadPhone: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/ai-action-log-server", () => ({ logAiAction: vi.fn() }));
vi.mock("@/lib/ai-reply-wait", async (orig) => ({ ...(await orig<typeof import("@/lib/ai-reply-wait")>()), AI_REPLY_WAIT_MS: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/supabase-server", () => ({ notifyInboxRealtime: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/broadcast-chat-mirror-server", () => ({ mirrorCampaignMessageOnReply: vi.fn() }));
vi.mock("@/lib/patient-intent-server", () => ({ classifyAndStorePatientIntent: vi.fn() }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: vi.fn() }));
vi.mock("@/lib/whatsapp", async (orig) => ({ ...(await orig<typeof import("@/lib/whatsapp")>()), sendWhatsAppMessage: sendMock }));

import { after } from "next/server";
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

  describe("atendente de IA ligado na conversa", () => {
    beforeEach(() => {
      prismaMock.contact.upsert.mockResolvedValue({ id: "contact1", phone: "5577988887777", name: "Maria" });
      prismaMock.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prismaMock));
      prismaMock.conversation.findFirst.mockResolvedValue({
        id: "conv1", clinicId: "clinic1", status: "OPEN", lastMessageAt: new Date(), tags: [],
        aiEnabled: true, aiConsentStatus: "ACCEPTED", marcadorId: null,
      });
      prismaMock.broadcastRecipient.findMany.mockResolvedValue([]);
      prismaMock.message.create.mockResolvedValue({});
      prismaMock.message.findFirst.mockResolvedValue(null);
      prismaMock.conversation.update.mockResolvedValue({});
      prismaMock.clinic.findUnique.mockResolvedValue({ tradeName: "Clínica" });
      sendMock.mockResolvedValue({ success: true });
      aiMock.getAiAttendantConfig.mockResolvedValue({ active: true, instructions: "", assistantName: null, bannedTerms: ["barato"] });
      aiMock.generateAiReply.mockResolvedValue({ text: "Olá, posso ajudar." });
    });

    /** Roda o que o webhook deixou para depois da resposta (after), como a Vercel faz. */
    const runAfter = async () => {
      for (const [fn] of vi.mocked(after).mock.calls) await (fn as () => Promise<void>)();
    };
    /** Última mensagem recebida da conversa, como o banco responde depois da espera. */
    const latestInbound = (keyId: string) =>
      prismaMock.message.findFirst.mockImplementation(async (args?: { select?: { whatsappKeyId?: boolean } }) =>
        args?.select?.whatsappKeyId ? { whatsappKeyId: keyId } : null
      );

    it("não responde na hora: espera o paciente terminar e responde à última mensagem", async () => {
      latestInbound("KEY1");
      prismaMock.conversation.findUnique.mockResolvedValue({ aiEnabled: true });
      await POST(evolutionRequest(upsertBody));
      expect(aiMock.generateAiReply).not.toHaveBeenCalled();
      await runAfter();
      expect(aiMock.generateAiReply).toHaveBeenCalledWith("conv1", "Clínica", "", "clinic1", ["barato"]);
      expect(sendMock).toHaveBeenCalledWith("5577988887777", "Olá, posso ajudar.", "ai_attendant.replied", "clinic1");
    });

    it("o paciente mandou outra mensagem durante a espera: esta não responde (a última responde por todas)", async () => {
      latestInbound("KEY2");
      prismaMock.conversation.findUnique.mockResolvedValue({ aiEnabled: true });
      await POST(evolutionRequest(upsertBody));
      await runAfter();
      expect(aiMock.generateAiReply).not.toHaveBeenCalled();
      expect(sendMock).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), "ai_attendant.replied", expect.anything());
    });

    it("a recepção assumiu durante a espera: a IA não responde por cima", async () => {
      latestInbound("KEY1");
      prismaMock.conversation.findUnique.mockResolvedValue({ aiEnabled: false });
      await POST(evolutionRequest(upsertBody));
      await runAfter();
      expect(aiMock.generateAiReply).not.toHaveBeenCalled();
    });

    it("resposta barrada pela lista da clínica: não envia o texto e passa para a equipe", async () => {
      latestInbound("KEY1");
      prismaMock.conversation.findUnique.mockResolvedValue({ aiEnabled: true });
      aiMock.generateAiReply.mockResolvedValue({ text: null, firstBlock: null, finalBlock: null, bannedRewritten: true, bannedBlock: true });
      await POST(evolutionRequest(upsertBody));
      await runAfter();
      expect(sendMock).toHaveBeenCalledWith("5577988887777", expect.any(String), "ai_attendant.failed_escalated", "clinic1");
      expect(prismaMock.aiInteractionLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ escalated: true, escalationReason: "Resposta da IA barrada: termo que a clínica não usa" }),
      });
    });

    it("pedido de humano escala na hora, sem esperar", async () => {
      await POST(evolutionRequest({ ...upsertBody, data: { ...upsertBody.data, message: { conversation: "quero falar com um atendente" } } }));
      expect(sendMock).toHaveBeenCalledWith("5577988887777", expect.any(String), "ai_attendant.escalated", "clinic1");
      expect(aiMock.generateAiReply).not.toHaveBeenCalled();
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
