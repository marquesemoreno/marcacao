import { errorSummary } from "@/lib/safe-error";
import { recordCallEvent } from "@/lib/missed-call-server";
import { applyAutoFunnelStage } from "@/lib/auto-funnel-stage-server";
import { isMarketingOptInReply, MARKETING_OPT_IN_REPLY } from "@/lib/marketing-consent";
import { matchClinicalUrgency } from "@/lib/clinical-urgency";
import { NextResponse, after } from "next/server";
import { handleSlotOfferReply, startSlotOfferForItem } from "@/lib/slot-offer-server";
import { classifyAndStorePatientIntent } from "@/lib/patient-intent-server";
import { replyCampaignAi } from "@/lib/campaign-ai-server";
import { mirrorCampaignMessageOnReply } from "@/lib/broadcast-chat-mirror-server";
import type { AppointmentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/token-crypto";
import { isInternalSecretAuthorized, isWebhookEnforced, webhookTokenVerdict } from "@/lib/request-auth";
import { logAiAction } from "@/lib/ai-action-log-server";
import { extractPatientData } from "@/lib/patient-data-extraction";
import { sendAppointmentConfirmation, sendWhatsAppMessage, formatToWhatsAppNumber, getEvolutionConfig, toggleNinthDigit } from "@/lib/whatsapp";
import { detectAcquisition } from "@/lib/acquisition";
import { extractClickRef } from "@/lib/ad-tracking";
import { fetchMediaBase64, uploadWhatsAppMedia, formatDuration } from "@/lib/whatsapp-media";
import { CHAT_AUTOMATION_COOLDOWN_MS, pickChatAutomation } from "@/lib/chat-automation-match";
import { formatFileSize } from "@/lib/format";
import { notifyInboxRealtime } from "@/lib/supabase-server";
import { MEDIA_DOWNLOAD_FAILED_PREFIX } from "@/lib/chat-messages";
import { isBroadcastOptOutReply } from "@/lib/broadcast-csv";
import { formatContactCardMessage } from "@/lib/whatsapp-vcard";
import { reopenIfResolved } from "@/lib/conversation-reopen";
import { MARCADOR_CHANNEL, extractMarcadorCode } from "@/lib/marcadores";
import { deviceOutboundTargetPhone, findPanelTwin } from "@/lib/device-outbound";
import { autoAssignNewConversation } from "@/lib/conversation-auto-assign";
import {
  URGENCY_TAG,
  MSP_LEAD_TAG,
  PARTNER_LEAD_TAG,
  NO_RESPONSE_TAG,
  CONFIRMED_TAG,
  CANCELLED_TAG,
  RESCHEDULED_TAG,
  WRONG_NUMBER_TAG,
  RESCHEDULE_PENDING_TAG,
  nextTagsForOutcome,
} from "@/lib/conversation-tags";
import { detectProcedureInterestTag, detectSourceTag } from "@/lib/auto-tags";
import { isKnownMspLeadPhone } from "@/lib/msp-lead-outreach";
import { isKnownPartnerLeadPhone } from "@/lib/ai-lead-outreach";
import { resolveStatusFromReply, isRescheduleReply, isWrongNumberReply, wasSentConfirmationPrompt } from "@/lib/appointment-reply";
import { classifyAppointmentReply } from "@/lib/appointment-reply-ai";
import { privacyForConversation } from "@/lib/ai-privacy-context";
import { buildBridgeConfirmationFollowUp } from "@/lib/bridge-confirmation";
import { addressReply, renderWelcome, shouldSendAddressReply, shouldSendWelcome } from "@/lib/welcome-message";
import { INSURANCE_REPLY_PREFIX, findMentionedInsurance, insuranceReply, shouldSendInsuranceReply } from "@/lib/insurance-reply";
import { extractBridgeNumeroFromNotes, confirmBridgeAppointment, verifyBridgeAppointmentPersisted } from "@/lib/hospital-bridge";
import {
  getAiAttendantConfig,
  buildAiDisclosureMessage,
  AI_CONSENT_ACCEPTED_REPLY,
  AI_HANDOFF_MESSAGE,
  parseConsentReply,
  matchEscalationTrigger,
  generateAiReply,
} from "@/lib/ai-attendant";
import { AI_REPLY_WAIT_MS, shouldAiReplyAfterWait } from "@/lib/ai-reply-wait";
import { CLINICAL_CLAIM_LABELS } from "@/lib/clinical-claim-guard";
import { delayedSentAt, lateDeliveryHours, lateDeliveryNote } from "@/lib/late-delivery";

type IncomingMedia =
  | { kind: "image" | "document"; mimeType: string; fileName: string; sizeBytes: number; key: Record<string, unknown> }
  | { kind: "audio"; mimeType: string; seconds: number; key: Record<string, unknown> };

type IncomingMessage = {
  phone: string;
  text: string;
  name?: string;
  media?: IncomingMedia;
  keyId?: string;
  quotedWhatsappKeyId?: string;
};

/** Toda mensagem do Baileys que responde/cita outra carrega seu próprio
 * `contextInfo.stanzaId` (o key.id da mensagem citada) — mesmo texto, imagem,
 * documento ou áudio, cada um no seu próprio objeto de mensagem. */
function extractStanzaId(messagePart: Record<string, unknown> | undefined): string | undefined {
  const contextInfo = messagePart?.contextInfo as Record<string, unknown> | undefined;
  return typeof contextInfo?.stanzaId === "string" ? contextInfo.stanzaId : undefined;
}

/**
 * Extrai a mensagem recebida no webhook da Evolution API v2 (ou payload simplificado).
 * Reconhece texto, imagem, documento e áudio — o conteúdo em si não vem no próprio
 * webhook (só metadados), é buscado depois via fetchMediaBase64 usando `media.key`.
 */
function extractIncomingMessage(body: unknown): IncomingMessage | null {
  if (!body || typeof body !== "object") return null;
  const payload = body as Record<string, unknown>;

  // Formato simplificado (curl/teste manual, compatível com UAZAPI/Z-API — ver
  // docs/obsidian/03 - APIs e Webhooks n8n.md). Nunca é o formato que a Evolution
  // API de verdade manda (ela sempre usa `data.key`/`data.message`, tratado abaixo),
  // mas se `fromMe` vier presente aqui mesmo assim, respeita — a trava anti-loop no
  // POST já lê `bodyRec?.fromMe` como fallback, então isto é só clareza extra.
  if (typeof payload.phone === "string" && typeof payload.text === "string") {
    if (payload.fromMe === true) return null;
    return {
      phone: formatToWhatsAppNumber(payload.phone),
      text: payload.text,
      name: typeof payload.name === "string" ? payload.name : undefined,
    };
  }

  const data = payload.data as Record<string, unknown> | undefined;
  const key = data?.key as Record<string, unknown> | undefined;
  const remoteJid = key?.remoteJid;
  const message = data?.message as Record<string, unknown> | undefined;
  const pushName = data?.pushName;

  if (typeof remoteJid !== "string") return null;
  const name = typeof pushName === "string" ? pushName : undefined;
  const phone = formatToWhatsAppNumber(remoteJid);
  // ID da mensagem no WhatsApp — guardado em Message.whatsappKeyId pra depois casar
  // com o evento "messages.delete" (mesmo campo já usado pra ack de mensagem enviada).
  const keyId = typeof key?.id === "string" ? key.id : undefined;

  const extended = message?.extendedTextMessage as Record<string, unknown> | undefined;
  const text = message?.conversation ?? extended?.text;
  if (typeof text === "string") {
    return { phone, text, name, keyId, quotedWhatsappKeyId: extractStanzaId(extended) };
  }

  // Cartão(ões) de contato (vCard) — antes caíam no `return null` e eram descartados.
  // Vira texto legível ("📇 Contato: Nome — +55 …"), um por linha. Vale também pro
  // eco fromMe, que passa por esta mesma função em handleDeviceOutbound.
  const contactCards = formatContactCardMessage(message);
  if (contactCards) {
    const part = (message?.contactMessage ?? message?.contactsArrayMessage) as Record<string, unknown> | undefined;
    return { phone, text: contactCards, name, keyId, quotedWhatsappKeyId: extractStanzaId(part) };
  }

  const audioMessage = message?.audioMessage as Record<string, unknown> | undefined;
  if (audioMessage && key && typeof audioMessage.mimetype === "string") {
    const seconds = Number(audioMessage.seconds ?? 0) || 0;
    return {
      phone,
      text: "🎤 Áudio recebido",
      name,
      keyId,
      quotedWhatsappKeyId: extractStanzaId(audioMessage),
      media: { kind: "audio", mimeType: audioMessage.mimetype, seconds, key },
    };
  }

  const imageMessage = message?.imageMessage as Record<string, unknown> | undefined;
  const documentMessage = message?.documentMessage as Record<string, unknown> | undefined;
  const mediaMessage = imageMessage ?? documentMessage;

  if (mediaMessage && key && typeof mediaMessage.mimetype === "string") {
    const caption = typeof mediaMessage.caption === "string" ? mediaMessage.caption : "";
    const isImage = Boolean(imageMessage);
    const fileName =
      typeof mediaMessage.fileName === "string"
        ? mediaMessage.fileName
        : isImage
          ? "imagem.jpg"
          : "documento";
    const sizeBytes = Number(mediaMessage.fileLength ?? 0) || 0;

    return {
      phone,
      text: caption || (isImage ? "📷 Imagem recebida" : "📄 Documento recebido"),
      name,
      keyId,
      quotedWhatsappKeyId: extractStanzaId(mediaMessage),
      media: { kind: isImage ? "image" : "document", mimeType: mediaMessage.mimetype, fileName, sizeBytes, key },
    };
  }

  return null;
}

const ACK_STATUS_MAP: Record<string, "SENT" | "DELIVERED" | "READ"> = {
  SERVER_ACK: "SENT",
  DELIVERY_ACK: "DELIVERED",
  READ: "READ",
  PLAYED: "READ",
};
const STATUS_RANK: Record<string, number> = { PENDING: 0, FAILED: 0, SENT: 1, DELIVERED: 2, READ: 3 };

/**
 * Trata o webhook "messages.update" (ack de entrega/leitura da Evolution API).
 * Só nos interessam acks de mensagens QUE NÓS enviamos (fromMe: true) — o keyId
 * é o Baileys key.id capturado no envio (ver sendWhatsAppMessage/sendWhatsAppMedia)
 * e gravado em Message.whatsappKeyId. Nunca regride o status (ex: um DELIVERY_ACK
 * atrasado não pode sobrescrever um READ que já chegou antes).
 */
async function handleMessageStatusUpdate(data: Record<string, unknown>) {
  const keyId = data.keyId;
  const fromMe = Boolean(data.fromMe);
  const mapped = typeof data.status === "string" ? ACK_STATUS_MAP[data.status] : undefined;

  if (!fromMe || typeof keyId !== "string" || !mapped) {
    await logInbound({ kind: "message_status_update", ...data }, "IGNORED");
    return;
  }

  const message = await prisma.message.findUnique({
    where: { whatsappKeyId: keyId },
    select: { id: true, status: true, conversation: { select: { clinicId: true } } },
  });
  if (!message) {
    await logInbound({ kind: "message_status_update", ...data, mapped }, "IGNORED");
    return;
  }
  if (STATUS_RANK[mapped] <= STATUS_RANK[message.status]) {
    await logInbound({ kind: "message_status_update", ...data, mapped, currentStatus: message.status }, "SKIPPED");
    return;
  }

  await prisma.message.update({
    where: { id: message.id },
    data: { status: mapped, ...(mapped === "READ" ? { readAt: new Date() } : {}) },
  });
  notifyInboxRealtime(message.conversation.clinicId).catch(() => {});
  await logInbound({ kind: "message_status_update", ...data, mapped, messageDbId: message.id }, "SUCCESS");
}

/**
 * Trata o webhook "messages.delete" — dispara quando alguém apaga uma mensagem no
 * WhatsApp (paciente ou atendente, "apagar para todos"). Formato real confirmado via
 * WebhookLog: `data.id` é o mesmo id do Baileys que já gravamos em Message.whatsappKeyId
 * ao enviar/receber. Não apaga a mensagem — só marca deletedAt, mantendo o conteúdo
 * original no banco (a tela troca a exibição por "Mensagem apagada").
 */
async function handleMessageDelete(data: Record<string, unknown>) {
  const keyId = data.id;
  if (typeof keyId !== "string") {
    await logInbound({ kind: "message_delete", ...data }, "IGNORED");
    return;
  }

  const message = await prisma.message.findUnique({
    where: { whatsappKeyId: keyId },
    select: { id: true, conversation: { select: { clinicId: true } } },
  });
  if (!message) {
    await logInbound({ kind: "message_delete", ...data }, "IGNORED");
    return;
  }

  await prisma.message.update({ where: { id: message.id }, data: { deletedAt: new Date() } });
  notifyInboxRealtime(message.conversation.clinicId).catch(() => {});
  await logInbound({ kind: "message_delete", ...data, messageDbId: message.id }, "SUCCESS");
}

/**
 * Trata a reação do paciente numa mensagem nossa/dele (Baileys manda como um
 * `message.reactionMessage` cujo `key.id` aponta pra mensagem original e `text`
 * é o emoji — `text` vazio significa "removeu a reação"). Nunca cria Message
 * nova, só muta `contactReaction` numa mensagem já existente.
 */
async function handleInboundReaction(reactionMessage: Record<string, unknown>) {
  const targetKey = reactionMessage.key as Record<string, unknown> | undefined;
  const keyId = targetKey?.id;
  const text = reactionMessage.text;

  if (typeof keyId !== "string") {
    await logInbound({ kind: "reaction", reactionMessage: reactionMessage as Prisma.InputJsonValue }, "IGNORED");
    return;
  }

  const message = await prisma.message.findUnique({
    where: { whatsappKeyId: keyId },
    select: { id: true, conversation: { select: { clinicId: true } } },
  });
  if (!message) {
    await logInbound({ kind: "reaction", keyId }, "IGNORED");
    return;
  }

  await prisma.message.update({
    where: { id: message.id },
    data: { contactReaction: typeof text === "string" && text.length > 0 ? text : null },
  });
  notifyInboxRealtime(message.conversation.clinicId).catch(() => {});
  await logInbound({ kind: "reaction", keyId, text: typeof text === "string" ? text : null, messageDbId: message.id }, "SUCCESS");
}

async function logInbound(payload: Prisma.InputJsonValue, status: string) {
  await prisma.webhookLog.create({
    data: {
      event: "whatsapp.inbound",
      payload,
      status,
      responseCode: null,
    },
  });
}

/**
 * Garante um Contact para o telefone e uma Conversation aberta no painel de atendimento.
 * `resolvedClinicId` já vem definido quando a mensagem chegou por uma instância exclusiva
 * de clínica (ver resolução por `instance` no POST) — nesse caso pula direto o fallback
 * de casar por Appointment/clínica-mais-antiga, que é só pra instância global compartilhada.
 */
/** Grava a resposta do paciente no lembrete D-1 do bridge (BridgeReminderLog) — base da
 * seção de Confirmações e da Receita Protegida do /clinic/relatorio. Casa pelo telefone
 * (com e sem 9º dígito) no lembrete mais recente ainda sem resposta dos últimos 4 dias.
 * Nunca derruba o fluxo do webhook. */
async function recordBridgeReminderResponse(clinicId: string, phone: string, response: "CONFIRMED" | "CANCELLED" | "RESCHEDULE") {
  try {
    const full = formatToWhatsAppNumber(phone);
    const variants = [full, toggleNinthDigit(full)].filter((v): v is string => !!v);
    const log = await prisma.bridgeReminderLog.findFirst({
      where: { clinicId, phone: { in: variants }, response: null, sentAt: { gte: new Date(Date.now() - 4 * 86400000) } },
      orderBy: { sentAt: "desc" },
    });
    if (log) {
      await prisma.bridgeReminderLog.update({ where: { id: log.id }, data: { response, respondedAt: new Date() } });
      // Cancelou pelo lembrete: vaga vai pra lista de espera (se a clínica ligou).
      if (response === "CANCELLED") after(() => startSlotOfferForItem(clinicId, { source: "BRIDGE", externalId: String(log.bridgeNumero), phone }));
    }
  } catch (error) {
    console.error("Falha ao registrar resposta do lembrete do bridge:", errorSummary(error));
  }
}

async function findOrCreateConversation(phone: string, name: string | undefined, resolvedClinicId?: string) {
  const fullPhone = formatToWhatsAppNumber(phone);
  const phoneSuffix = fullPhone.slice(-11);

  const contact = await prisma.contact.upsert({
    where: { phone: fullPhone },
    update: name ? { name } : {},
    create: { phone: fullPhone, name: name ?? fullPhone },
  });

  // Instância global: reaproveita qualquer conversa já existente do contato (comportamento
  // original). Instância exclusiva: só reaproveita se já houver conversa DESSA clínica com
  // esse contato — senão cria uma nova, em vez de herdar uma conversa antiga de outra clínica
  // (ex: o mesmo telefone já ter escrito pro número compartilhado antes).
  //
  // Tudo dentro de uma trava consultiva por contactId (pg_advisory_xact_lock, liberada
  // sozinha no fim da transação): sem ela, duas mensagens do WhatsApp chegando quase juntas
  // pro mesmo telefone (ex: imagem + legenda, ou reentrega do webhook da Evolution API)
  // podiam ambas passar pelo "findFirst" antes de qualquer "create" confirmar, e cada uma
  // criava sua própria Conversation pro mesmo Contact — o paciente aparecendo em duas
  // conversas diferentes na tela do atendente. A trava serializa esse trecho por contato;
  // contatos diferentes não se bloqueiam entre si.
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${contact.id})::bigint)`;

    const existingConversation = await tx.conversation.findFirst({
      where: resolvedClinicId ? { contactId: contact.id, clinicId: resolvedClinicId } : { contactId: contact.id },
      orderBy: { createdAt: "desc" },
    });
    if (existingConversation) {
      return { contact, conversation: existingConversation, isNewConversation: false };
    }

    let clinicId = resolvedClinicId;

    if (!clinicId) {
      const appointment = await tx.appointment.findFirst({
        where: {
          patientPhone: { endsWith: phoneSuffix },
          status: { in: ["PENDING", "CONFIRMED"] },
        },
        orderBy: { createdAt: "desc" },
        select: { clinicProcedure: { select: { clinicId: true } } },
      });
      clinicId = appointment?.clinicProcedure.clinicId;
    }

    if (!clinicId) {
      const defaultClinic = await tx.clinic.findFirst({
        where: { active: true },
        orderBy: { createdAt: "asc" },
      });
      clinicId = defaultClinic?.id;
    }

    if (!clinicId) {
      return { contact, conversation: null, isNewConversation: false };
    }

    const conversation = await tx.conversation.create({
      data: {
        clinicId,
        contactId: contact.id,
        status: "OPEN",
        lastMessageAt: new Date(),
        ...(await autoAssignNewConversation(tx, clinicId)),
      },
    });
    return { contact, conversation, isNewConversation: true };
  });
}

/** Espera antes de checar duplicidade de uma mensagem fromMe — o painel e as automações
 * (lembrete, confirmação, opt-out…) gravam a Message só DEPOIS que a Evolution responde,
 * e o webhook dessa mesma mensagem costuma chegar antes disso. */
const DEVICE_OUTBOUND_SETTLE_MS = 4000;

/**
 * C1 — resposta da clínica enviada FORA do painel (WhatsApp do celular / WhatsApp Web),
 * webhook messages.upsert com key.fromMe. Antes era só logada e descartada, então a
 * conversa parecia sem resposta: fila toda "Sem dono", 1ª resposta de 120 h nos
 * relatórios. Agora vira Message OUTBOUND com sentFromDevice (sem atendente — não dá pra
 * saber quem mandou). Mensagem que o próprio painel/automação enviou também volta como
 * fromMe: deduplica por key.id e, se o painel ainda não gravou o keyId, pelo texto
 * (findPanelTwin). Não atribui dono, não dispara IA/automação nenhuma.
 */
async function handleDeviceOutbound(
  body: unknown,
  keyObj: Record<string, unknown> | undefined,
  resolvedClinicId: string | undefined,
  evolutionConfig: Parameters<typeof fetchMediaBase64>[1]
) {
  const keyId = typeof keyObj?.id === "string" ? keyObj.id : undefined;
  const phone = keyObj ? deviceOutboundTargetPhone(keyObj) : null;
  if (!phone) return "ignored_target";

  const incoming = extractIncomingMessage(body);
  if (!incoming) return "ignored_type";

  await new Promise((resolve) => setTimeout(resolve, DEVICE_OUTBOUND_SETTLE_MS));
  if (keyId && (await prisma.message.findUnique({ where: { whatsappKeyId: keyId }, select: { id: true } }))) {
    return "duplicate";
  }

  const fullPhone = formatToWhatsAppNumber(phone);
  const alt = toggleNinthDigit(fullPhone);
  const contact = await prisma.contact.findFirst({ where: { phone: { in: alt ? [fullPhone, alt] : [fullPhone] } } });

  // Instância compartilhada (sem clínica resolvida): só grava em conversa que já existe —
  // não dá pra adivinhar de qual clínica é uma conversa nova puxada pelo celular.
  let conversation = contact
    ? await prisma.conversation.findFirst({
        where: { contactId: contact.id, channel: "WHATSAPP", ...(resolvedClinicId ? { clinicId: resolvedClinicId } : {}) },
        orderBy: { createdAt: "desc" },
      })
    : null;
  if (!conversation) {
    if (!resolvedClinicId) return "no_conversation";
    // Clínica puxou conversa nova pelo celular. Nome fica o telefone: o pushName de um
    // evento fromMe é o da própria clínica, não do paciente.
    const created = await findOrCreateConversation(fullPhone, undefined, resolvedClinicId);
    conversation = created.conversation;
    if (!conversation) return "no_conversation";
  }

  const at = new Date();
  const recentPanel = await prisma.message.findMany({
    where: { conversationId: conversation.id, direction: "OUTBOUND", whatsappKeyId: null, createdAt: { gte: new Date(at.getTime() - 3 * 60 * 1000) } },
    select: { id: true, content: true, whatsappKeyId: true, createdAt: true },
  });
  const twin = findPanelTwin(recentPanel, { content: incoming.text, at });
  if (twin) {
    if (keyId) await prisma.message.update({ where: { id: twin.id }, data: { whatsappKeyId: keyId } }).catch(() => {});
    return "duplicate";
  }

  let media: Record<string, string> = {};
  let content = incoming.text;
  if (incoming.media) {
    const result = await fetchMediaBase64(incoming.media.key, evolutionConfig);
    const uploaded = result.success
      ? await uploadWhatsAppMedia(conversation.id, Buffer.from(result.base64, "base64"), incoming.media.mimeType)
      : null;
    if (uploaded) {
      media =
        incoming.media.kind === "audio"
          ? { type: "AUDIO", mediaPath: uploaded.path, mimeType: incoming.media.mimeType, audioDuration: formatDuration(incoming.media.seconds) }
          : {
              type: "ATTACHMENT",
              mediaPath: uploaded.path,
              mimeType: incoming.media.mimeType,
              attachmentName: incoming.media.fileName,
              attachmentSize: formatFileSize(uploaded.sizeBytes || incoming.media.sizeBytes),
            };
      // Texto padrão de mídia recebida ("📷 Imagem recebida") não faz sentido pra envio.
      if (/recebid[oa]$/.test(content)) content = "";
    } else {
      content = `${MEDIA_DOWNLOAD_FAILED_PREFIX} o anexo enviado pelo celular.`;
    }
  }

  await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: "OUTBOUND",
      status: "SENT",
      content,
      whatsappKeyId: keyId,
      sentFromDevice: true,
      ...(media as Partial<Prisma.MessageUncheckedCreateInput>),
    },
  });
  await prisma.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: at } });
  // Valor/agendamento mandado pelo celular também move a etapa do CRM.
  if (content) await applyAutoFunnelStage(conversation.id, content);
  // Respondeu pelo celular = viu as mensagens do paciente (como no WhatsApp). Sem isso
  // elas ficavam "não lidas" pra sempre no painel e inflavam os contadores.
  await prisma.message.updateMany({
    where: { conversationId: conversation.id, direction: "INBOUND", readAt: null, createdAt: { lte: at } },
    data: { readAt: at },
  });
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return "saved";
}

// Explícito: a mensagem recebida roda dentro do pedido (download de mídia, transcrição, IA,
// várias consultas) e o trabalho de after() conta no mesmo tempo. Sem isso vale o padrão
// do plano, que pode cortar no meio e perder a gravação.
export const maxDuration = 120;

/** Uma linha por mensagem recebida, pra dar pra ver no log da Vercel se a instância está
 * entregando, se veio com o token e o que a rota fez. Só instância, tipo do evento, token e
 * resultado — nada de telefone, nome ou texto. Só messages.upsert, pra não encher o log
 * com os avisos de entrega/leitura. */
async function logArrival(body: unknown, token: string, response: Response) {
  const rec = body as { event?: unknown; instance?: unknown; data?: Record<string, unknown> };
  const kind = typeof rec.event === "string" ? rec.event.toLowerCase().replace(/_/g, ".") : "";
  if (kind !== "messages.upsert") return;
  // Tipo do endereço do remetente (nunca o endereço em si): "pn" = telefone, "lid" = o
  // identificador novo do WhatsApp que não é telefone, "group" = grupo.
  const key = rec.data?.key as Record<string, unknown> | undefined;
  const jid = typeof key?.remoteJid === "string" ? key.remoteJid : "";
  const jidKind = jid.endsWith("@s.whatsapp.net")
    ? "pn"
    : jid.endsWith("@lid")
      ? "lid"
      : jid.endsWith("@g.us")
        ? "group"
        : jid
          ? "other"
          : null;
  // Atraso entre o WhatsApp carimbar a mensagem e ela chegar aqui: alto = a instância
  // estava parada e descarregou a fila.
  const stamp = Number(rec.data?.messageTimestamp);
  const delaySec = Number.isFinite(stamp) && stamp > 0 ? Math.max(0, Math.round(Date.now() / 1000 - stamp)) : null;
  const parsed = (await response.clone().json().catch(() => null)) as { status?: unknown; reason?: unknown } | null;
  const result = typeof parsed?.status === "string" ? parsed.status : typeof parsed?.reason === "string" ? parsed.reason : null;
  console.log(
    JSON.stringify({
      event: "wa_webhook",
      instance: typeof rec.instance === "string" ? rec.instance.slice(0, 80) : null,
      // Os campos que mais importam primeiro: a tela de logs corta a linha.
      result: result ? result.slice(0, 60) : null,
      jid: jidKind,
      fromMe: key?.fromMe === true,
      delaySec,
      token,
      http: response.status,
      kind,
    })
  );
}

export async function POST(request: Request) {
  const requiredSecret = process.env.WHATSAPP_WEBHOOK_SECRET;
  if (!requiredSecret) {
    console.warn("WHATSAPP_WEBHOOK_SECRET não configurado: webhook da Evolution aceita qualquer remetente.");
  }
  const verdict = webhookTokenVerdict(
    request.headers.get("x-webhook-token"),
    requiredSecret,
    isWebhookEnforced(process.env.WHATSAPP_WEBHOOK_ENFORCE)
  );
  if (verdict === "rejected") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (verdict === "unverified") {
    // Etapa de preparo: aceita, mas avisa qual instância ainda manda sem o token — só o
    // nome da instância, nada da mensagem. Enquanto este aviso aparecer, não ligar a trava.
    const instance = (body as { instance?: unknown }).instance;
    console.warn(
      "Webhook do WhatsApp sem x-webhook-token válido. Instância:",
      typeof instance === "string" ? instance.slice(0, 80) : "(desconhecida)"
    );
  }
  // Encaminhamento interno da API oficial (webhooks/whatsapp-cloud): a clínica vem no
  // cabeçalho, aceito só com o segredo interno (CRON_SECRET).
  const internal = isInternalSecretAuthorized(request.headers.get("x-internal-secret"), process.env.CRON_SECRET);
  const forcedClinicId = internal ? request.headers.get("x-cloud-clinic-id") ?? undefined : undefined;
  try {
    const response = await processWhatsappWebhook(body, forcedClinicId);
    await logArrival(body, verdict, response);
    return response;
  } catch (error) {
    // Proteção geral: erro inesperado (banco fora, bug) vira 500 pra quem mandou tentar de
    // novo — a Evolution, ou a rota da API oficial, que então grava a mensagem direto. O
    // reenvio é seguro: mensagem já gravada é pulada pela checagem de whatsappKeyId.
    // Só a 1ª linha e o código do erro: erro de validação do Prisma traz os argumentos da
    // consulta (nome, telefone, texto) nas linhas seguintes. O corpo vai inteiro no log
    // (como nos outros registros de whatsapp.inbound) pra dar pra reprocessar.
    const code = (error as { code?: unknown })?.code;
    const summary = (error instanceof Error ? error.message : String(error)).split("\n")[0].slice(0, 300);
    console.error("Falha ao processar webhook do WhatsApp:", typeof code === "string" ? `${code} ${summary}` : summary);
    await prisma.webhookLog
      .create({
        data: {
          event: "whatsapp.inbound",
          payload: { kind: "processing_error", error: summary, code: typeof code === "string" ? code : null, body },
          status: "FAILED",
          responseCode: 500,
        },
      })
      .catch(() => {});
    return NextResponse.json({ ok: false, error: "processing_failed" }, { status: 500 });
  }
}

/** Processamento do evento no formato da Evolution — também usado pela API oficial
 * (webhooks/whatsapp-cloud), que converte a mensagem recebida pra esse formato e passa a
 * clínica direto (`forcedClinicId`), reaproveitando toda a automação (lembretes, Jev, IA,
 * urgência, opt-in/out). Os envios saem pela API oficial via sendWhatsApp* (whatsapp.ts). */
async function processWhatsappWebhook(body: Prisma.InputJsonValue, forcedClinicId?: string) {
  const bodyRec = body as Record<string, unknown>;
  const dataPayload = bodyRec?.data as Record<string, unknown> | undefined;

  // =========================================================================
  // -1. RESOLUÇÃO DE INSTÂNCIA: a Evolution API manda o nome da instância que
  // originou o evento em `body.instance`. Se bater com uma instância exclusiva
  // de clínica (painel admin → WhatsApp), toda a mensagem já nasce vinculada
  // àquela clínica — sem depender do fallback por Appointment/clínica-padrão,
  // que continua existindo só pra instância global compartilhada.
  // =========================================================================
  const instanceNameFromPayload = typeof bodyRec.instance === "string" ? bodyRec.instance : undefined;
  const dedicatedInstance = instanceNameFromPayload
    ? await prisma.whatsappInstance.findUnique({ where: { instanceName: instanceNameFromPayload } })
    : null;
  const resolvedClinicId = forcedClinicId ?? dedicatedInstance?.clinicId;
  const evolutionConfig = dedicatedInstance
    ? { apiUrl: dedicatedInstance.apiUrl, apiKey: decryptToken(dedicatedInstance.apiKey), instanceName: dedicatedInstance.instanceName }
    : await getEvolutionConfig();

  // =========================================================================
  // 0. ACK DE ENTREGA/LEITURA: evento separado, tratado antes da trava anti-loop
  // (que ignoraria fromMe:true e descartaria justamente os acks das nossas mensagens)
  // =========================================================================
  if (bodyRec.event === "messages.update" && dataPayload) {
    await handleMessageStatusUpdate(dataPayload);
    return NextResponse.json({ ok: true, status: "message_status_update" }, { status: 200 });
  }

  // Mesma lógica: precisa vir antes da trava anti-loop porque o próprio atendente
  // pode apagar uma mensagem que ele mandou (fromMe:true nesse caso).
  if (bodyRec.event === "messages.delete" && dataPayload) {
    await handleMessageDelete(dataPayload);
    return NextResponse.json({ ok: true, status: "message_deleted" }, { status: 200 });
  }

  // Ligação pelo WhatsApp (evento CALL): só grava. Quem decide se manda a mensagem de
  // ligação perdida, ou cria a tarefa, é o cron missed-call-recovery (src/lib/missed-call.ts).
  if (bodyRec.event === "call") {
    if (!resolvedClinicId) return NextResponse.json({ ok: true, status: "call_ignored_no_clinic" }, { status: 200 });
    const status = await recordCallEvent(resolvedClinicId, bodyRec.data);
    return NextResponse.json({ ok: true, status: `call_${status}` }, { status: 200 });
  }

  // FASE DE CAPTURA (não processa ainda) — sincronização de histórico
  // (syncFullHistory, ver setEvolutionSyncFullHistory) chega por esse evento
  // separado, formato ainda não documentado oficialmente. Extrai só o essencial
  // de cada mensagem (quem/quando/tipo/texto curto) — os metadados de mídia
  // (fileSha256, mediaKey etc, como array de bytes no JSON) infla cada lote pra
  // vários MB à toa; guardar isso bruto estourava o limite de truncamento e
  // corrompia o JSON salvo. Ainda não cria Contact/Conversation/Message aqui.
  if (bodyRec.event === "messages.set") {
    const rawMessages = Array.isArray(dataPayload) ? dataPayload : Array.isArray(bodyRec.data) ? (bodyRec.data as unknown[]) : [];
    const summarized = (rawMessages as Record<string, unknown>[]).map((m) => {
      const key = m.key as Record<string, unknown> | undefined;
      const message = m.message as Record<string, unknown> | undefined;
      const text =
        (message?.conversation as string | undefined) ??
        (message?.extendedTextMessage as Record<string, unknown> | undefined)?.text ??
        (message?.imageMessage as Record<string, unknown> | undefined)?.caption ??
        (message?.videoMessage as Record<string, unknown> | undefined)?.caption ??
        (message?.documentMessage as Record<string, unknown> | undefined)?.caption ??
        null;
      return {
        remoteJid: key?.remoteJid ?? null,
        fromMe: key?.fromMe ?? null,
        pushName: m.pushName ?? null,
        messageType: m.messageType ?? (message ? Object.keys(message)[0] : null),
        messageTimestamp: m.messageTimestamp ?? null,
        status: m.status ?? null,
        text,
      };
    });
    await prisma.webhookLog.create({
      data: {
        event: "whatsapp.history_sync_capture",
        payload: {
          instance: instanceNameFromPayload ?? null,
          isLatest: bodyRec.isLatest ?? null,
          progress: bodyRec.progress ?? null,
          count: summarized.length,
          messages: summarized,
        },
        status: "SUCCESS",
        responseCode: null,
      },
    });
    return NextResponse.json({ ok: true, status: "history_sync_captured" }, { status: 200 });
  }

  // =========================================================================
  // 1. TRAVA ANTI-LOOP: ignora mensagens enviadas pela própria instância / bot / atendente
  //
  // Investigado (09/2026) um relato de mensagem do celular do operador aparecendo
  // trocada/invertida na conversa do paciente: auditoria no banco (webhookLog +
  // Message) não achou nenhum par de mensagens com direção invertida e mesmo
  // conteúdo — o `isFromMe` abaixo já cobre os 3 formatos de payload que a
  // Evolution API manda (key.fromMe, data.fromMe, fromMe na raiz) e, quando
  // verdadeiro, a mensagem é só logada como "outbound_from_device" (ver abaixo),
  // nunca vira Message. Se o sintoma voltar, o primeiro lugar a olhar é o
  // `webhookLog` com esse `kind` pra achar o payload bruto do evento suspeito.
  // =========================================================================
  const keyObj = (dataPayload?.key || bodyRec?.key) as Record<string, unknown> | undefined;
  const isFromMe = Boolean(
    keyObj?.fromMe ?? dataPayload?.fromMe ?? bodyRec?.fromMe
  );

  if (isFromMe) {
    // Resposta enviada fora do painel (celular / WhatsApp Web) — ver handleDeviceOutbound.
    // O log "outbound_from_device" continua (alimenta o contador do admin), agora com o
    // resultado: saved = virou mensagem na conversa; duplicate = era do próprio painel.
    let outcome = "error";
    try {
      outcome = await handleDeviceOutbound(body, keyObj, resolvedClinicId, evolutionConfig);
    } catch (error) {
      console.error("Falha ao gravar mensagem enviada pelo celular:", errorSummary(error));
    }
    if (outcome !== "duplicate") {
      await logInbound(
        {
          kind: "outbound_from_device",
          outcome,
          remoteJid: keyObj?.remoteJid ?? null,
          instance: instanceNameFromPayload ?? null,
          clinicId: resolvedClinicId ?? null,
        },
        outcome === "saved" ? "SUCCESS" : "IGNORED"
      );
    }
    return NextResponse.json({ ok: true, status: `outbound_from_device:${outcome}` }, { status: 200 });
  }

  const reactionMessage = (dataPayload?.message as Record<string, unknown> | undefined)?.reactionMessage as
    | Record<string, unknown>
    | undefined;
  if (reactionMessage) {
    await handleInboundReaction(reactionMessage);
    return NextResponse.json({ ok: true, status: "reaction" }, { status: 200 });
  }

  const incoming = extractIncomingMessage(body);
  if (!incoming) {
    await logInbound(body, "IGNORED");
    return NextResponse.json({ ignored: true, reason: "non_message_event" }, { status: 200 });
  }

  // Reenvio (Evolution tentando de novo, ou a API oficial depois de um 500) de mensagem que
  // já está gravada: não grava de novo (estouraria a chave única de whatsappKeyId) nem roda
  // a automação outra vez (responderia o paciente em dobro).
  if (incoming.keyId && (await prisma.message.findUnique({ where: { whatsappKeyId: incoming.keyId }, select: { id: true } }))) {
    return NextResponse.json({ ok: true, status: "duplicate" }, { status: 200 });
  }

  // =========================================================================
  // 2. REGISTRO E APRESENTAÇÃO NA CAIXA DE ENTRADA DO CHAT (/admin/inbox)
  // =========================================================================
  const { contact, conversation, isNewConversation } = await findOrCreateConversation(incoming.phone, incoming.name, resolvedClinicId);
  // Estado ANTES desta mensagem — a saudação ampliada (src/lib/welcome-message.ts) cumprimenta
  // quem volta depois de um atendimento finalizado.
  const previousStatus = conversation?.status ?? null;
  const previousLastMessageAt = conversation?.lastMessageAt ?? null;

  // Opt-out de disparo em massa (LGPD — saída fácil de mensagem não solicitada, ver
  // src/lib/broadcast.ts). Independente do fluxo de IA/automação abaixo, e permanente
  // pra qualquer clínica: uma vez que a pessoa pede pra sair, nunca mais entra em
  // campanha nenhuma enquanto isso não for revertido manualmente. isBroadcastOptOutReply
  // nunca usa "1"/"2"/"cancelar" sozinho — esses já significam confirmar/cancelar
  // consulta no fluxo mais abaixo (resolveStatusFromReply), usar aqui roubaria essa resposta.
  // Opt-in de campanhas ("QUERO RECEBER") — consentimento registrado só para ESTA clínica.
  if (conversation && isMarketingOptInReply(incoming.text)) {
    await prisma.contactClinicProfile.upsert({
      where: { contactId_clinicId: { contactId: contact.id, clinicId: conversation.clinicId } },
      create: { contactId: contact.id, clinicId: conversation.clinicId, marketingConsentAt: new Date(), marketingConsentSource: "whatsapp" },
      update: { marketingConsentAt: new Date(), marketingConsentSource: "whatsapp" },
    });
    if (contact.optedOutOfBroadcastsAt) await prisma.contact.update({ where: { id: contact.id }, data: { optedOutOfBroadcastsAt: null } });
    const optInResult = await sendWhatsAppMessage(incoming.phone, MARKETING_OPT_IN_REPLY, "broadcast.opt_in", resolvedClinicId);
    await prisma.message.create({
      data: { conversationId: conversation.id, direction: "OUTBOUND", content: MARKETING_OPT_IN_REPLY, status: optInResult.success ? "DELIVERED" : "FAILED" },
    });
    notifyInboxRealtime(conversation.clinicId).catch(() => {});
    return NextResponse.json({ ok: true, status: "opted_in" }, { status: 200 });
  }

  if (isBroadcastOptOutReply(incoming.text)) {
    if (!contact.optedOutOfBroadcastsAt) {
      await prisma.contact.update({ where: { id: contact.id }, data: { optedOutOfBroadcastsAt: new Date() } });
    }
    const optOutReply = "Você não vai mais receber nossos avisos. Se quiser voltar a receber, é só nos chamar por aqui.";
    const optOutResult = await sendWhatsAppMessage(incoming.phone, optOutReply, "broadcast.opt_out", resolvedClinicId);
    if (conversation) {
      await prisma.message.create({
        data: { conversationId: conversation.id, direction: "OUTBOUND", content: optOutReply, status: optOutResult.success ? "DELIVERED" : "FAILED" },
      });
    }
    notifyInboxRealtime(conversation?.clinicId).catch(() => {});
    return NextResponse.json({ ok: true, status: "opted_out" }, { status: 200 });
  }

  if (conversation) {
    type MediaData =
      | { type: "ATTACHMENT"; mediaPath: string; mimeType: string; attachmentName: string; attachmentSize: string }
      | { type: "AUDIO"; mediaPath: string; mimeType: string; audioDuration: string };

    let mediaData: MediaData | null = null;

    if (incoming.media) {
      const mediaResult = await fetchMediaBase64(incoming.media.key, evolutionConfig);
      const uploaded = mediaResult.success
        ? await uploadWhatsAppMedia(conversation.id, Buffer.from(mediaResult.base64, "base64"), incoming.media.mimeType)
        : null;

      const incomingFileName = "fileName" in incoming.media ? incoming.media.fileName : null;
      if (!mediaResult.success) {
        await logInbound(
          { kind: "media_download_failed", fileName: incomingFileName, mimeType: incoming.media.mimeType, error: mediaResult.error },
          "FAILED"
        );
      } else if (!uploaded) {
        await logInbound(
          { kind: "media_upload_failed", fileName: incomingFileName, mimeType: incoming.media.mimeType },
          "FAILED"
        );
      }

      if (uploaded) {
        mediaData =
          incoming.media.kind === "audio"
            ? {
                type: "AUDIO",
                mediaPath: uploaded.path,
                mimeType: incoming.media.mimeType,
                // API oficial não informa a duração (0:00) — o player lê do próprio arquivo.
                audioDuration: formatDuration(incoming.media.seconds),
              }
            : {
                type: "ATTACHMENT",
                mediaPath: uploaded.path,
                mimeType: incoming.media.mimeType,
                attachmentName: incoming.media.fileName,
                attachmentSize: formatFileSize(uploaded.sizeBytes || incoming.media.sizeBytes),
              };
      }
    }

    const failedMediaNotice = incoming.media && !mediaData
      ? incoming.media.kind === "audio"
        ? `${MEDIA_DOWNLOAD_FAILED_PREFIX} o áudio recebido.`
        : `${MEDIA_DOWNLOAD_FAILED_PREFIX} o anexo recebido (${incoming.media.fileName}).`
      : null;

    // Resposta/citação feita direto no WhatsApp (não pelo nosso botão "Responder") —
    // `stanzaId` só vira `quotedMessageId` se a mensagem citada já existir no nosso
    // banco; senão fica null sem quebrar o recebimento (ex: citou algo de antes da
    // conversa existir aqui, ou de outra instância).
    const quotedMessage = incoming.quotedWhatsappKeyId
      ? await prisma.message.findUnique({ where: { whatsappKeyId: incoming.quotedWhatsappKeyId }, select: { id: true } })
      : null;

    // Respondendo a uma campanha: a mensagem que ele recebeu entra no Chat antes da resposta.
    await mirrorCampaignMessageOnReply({ conversationId: conversation.id, clinicId: conversation.clinicId, phone: incoming.phone });

    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction: "INBOUND",
        content: failedMediaNotice ?? incoming.text,
        status: "DELIVERED",
        whatsappKeyId: incoming.keyId,
        createdAt: delayedSentAt(dataPayload?.messageTimestamp, new Date()),
        quotedMessageId: quotedMessage?.id,
        ...(mediaData ?? {}),
      },
    });
    // CPF/convênio soltos na mensagem viram sugestão na ficha (a atendente aplica ou descarta).
    if (!mediaData && !failedMediaNotice) {
      try {
        const found = extractPatientData(incoming.text);
        const pf = found.cpf || found.convenio
          ? await prisma.contactClinicProfile.findUnique({
              where: { contactId_clinicId: { contactId: contact.id, clinicId: conversation.clinicId } },
              select: { cpf: true, convenio: true },
            })
          : null;
        const cpf = found.cpf && !pf?.cpf ? found.cpf : undefined;
        const convenio = found.convenio && !pf?.convenio ? found.convenio : undefined;
        if (cpf || convenio) {
          await prisma.patientDataSuggestion.upsert({
            where: { conversationId: conversation.id },
            create: { conversationId: conversation.id, cpf, convenio },
            update: { ...(cpf ? { cpf } : {}), ...(convenio ? { convenio } : {}) },
          });
        }
      } catch (error) {
        console.error("Falha ao registrar sugestão de dados do paciente:", errorSummary(error));
      }
    }
    // Intenção do paciente pro Chat (Jev) — roda depois da resposta, nunca atrasa o webhook.
    if (!mediaData && !failedMediaNotice && incoming.text.trim()) {
      const conversationId = conversation.id;
      after(() => classifyAndStorePatientIntent(conversationId));
    }
    await prisma.conversation.update({
      where: { id: conversation.id },
      // archivedAt: null sempre — mensagem de verdade do paciente nunca pode ficar
      // escondida numa conversa arquivada e esquecida (ver Conversation.archivedAt).
      data: { lastMessageAt: new Date(), archivedAt: null, ...reopenIfResolved(conversation) },
    });

    // =========================================================================
    // 2.05 TRIAGEM DE URGÊNCIA CLÍNICA: roda em TODA mensagem, de QUALQUER
    // clínica — antes, matchEscalationTrigger só era checado dentro do fluxo de
    // IA (2.2 abaixo), então clínica sem IA ativa (Urolaser, Santa Clara, RC)
    // nunca tinha esse alerta nenhum. Marca a conversa com uma tag de destaque
    // visual na fila (ver URGENCY_TAG, InboxLayout) e grava histórico em
    // MessageTriage pra auditoria — nunca bloqueia nem muda o resto do fluxo.
    // =========================================================================
    // Só urgência CLÍNICA (sintoma grave/emergência) — "remarcar urgente", pedido de
    // humano e reclamação não acendem o alarme (ver clinical-urgency.ts).
    // Gestão liga/desliga em Ações da IA (Clinic.urgencyTagEnabled); desligado por padrão.
    const urgencyReason = matchClinicalUrgency(incoming.text);
    const urgencyOn = urgencyReason
      ? (await prisma.clinic.findUnique({ where: { id: conversation.clinicId }, select: { urgencyTagEnabled: true } }))?.urgencyTagEnabled
      : false;
    if (urgencyReason && urgencyOn) {
      await prisma.messageTriage.create({
        data: { conversationId: conversation.id, messageContent: incoming.text, redFlags: [urgencyReason] },
      });
      if (!conversation.tags.includes(URGENCY_TAG)) {
        await prisma.conversation.update({
          where: { id: conversation.id },
          data: { tags: { push: URGENCY_TAG } },
        });
      }
    }

    // =========================================================================
    // 2.06 TAGS AUTOMÁTICAS DE GERENCIAMENTO DE LEADS: interesse em procedimento
    // (por palavra-chave, ver detectProcedureInterestTag), origem do primeiro
    // contato (melhor esforço, só na primeira mensagem de verdade da conversa) e
    // remoção de "sem retorno" assim que o paciente responde de novo (a tag só é
    // aplicada pelo cron de src/app/api/cron/no-response-tagging). Igual à
    // triagem de urgência acima: nunca bloqueia nem muda o resto do fluxo.
    // =========================================================================
    const tagsToPush: string[] = [];
    const procedureTag = detectProcedureInterestTag(incoming.text);
    if (procedureTag && !conversation.tags.includes(procedureTag)) tagsToPush.push(procedureTag);
    // Resposta a campanha de marketing com tag de acompanhamento (ex: Outubro Rosa): o
    // paciente que não tinha conversa ainda não recebeu a tag no envio — marca aqui.
    try {
      const phones = [incoming.phone, toggleNinthDigit(incoming.phone)].filter((p): p is string => !!p);
      const recent = await prisma.broadcastRecipient.findMany({
        where: {
          phone: { in: phones },
          status: "SENT",
          sentAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
          campaign: { clinicId: conversation.clinicId, tagOnSend: { not: null } },
        },
        select: { campaign: { select: { tagOnSend: true } } },
      });
      for (const r of recent) {
        const tag = r.campaign.tagOnSend;
        if (tag && tag !== RESCHEDULE_PENDING_TAG && !conversation.tags.includes(tag) && !tagsToPush.includes(tag)) tagsToPush.push(tag);
      }
    } catch (error) {
      console.error("Falha ao marcar resposta de campanha:", errorSummary(error));
    }
    if (isNewConversation) {
      const sourceTag = detectSourceTag(incoming.text);
      if (sourceTag && !conversation.tags.includes(sourceTag)) tagsToPush.push(sourceTag);
    }
    // Canal de aquisição (ver src/lib/acquisition.ts) — só na 1ª mensagem da conversa,
    // que é a que carrega o anúncio/texto pré-preenchido. Falha aqui nunca bloqueia.
    if (isNewConversation) {
      try {
        const rules = await prisma.acquisitionRule.findMany({
          where: { clinicId: conversation.clinicId },
          select: { keyword: true, channel: true },
        });
        const acquisition = detectAcquisition({ text: incoming.text, data: dataPayload }, rules);
        await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            acquisitionChannel: acquisition.channel,
            acquisitionDetail: acquisition.detail,
            acquisitionAdId: acquisition.adId,
          },
        });
      } catch (error) {
        console.error("Falha ao detectar canal de aquisição:", errorSummary(error));
      }
    }

    // Clique pago do site ("ref:<token>", ver src/lib/ad-tracking.ts e /api/track/click):
    // liga a conversa ao gclid/fbclid para exportar a conversão depois. Qualquer mensagem
    // serve (paciente com conversa aberta também clica no anúncio). Nunca bloqueia.
    const clickRef = extractClickRef(incoming.text);
    if (clickRef) {
      try {
        const click = await prisma.adClick.findFirst({
          where: { token: clickRef, conversationId: null, createdAt: { gte: new Date(Date.now() - 90 * 86_400_000) } },
          select: { id: true, utmCampaign: true },
        });
        const alreadyLinked = click
          ? await prisma.adClick.findUnique({ where: { conversationId: conversation.id }, select: { id: true } })
          : null;
        if (click && !alreadyLinked) {
          await prisma.adClick.update({ where: { id: click.id }, data: { conversationId: conversation.id, matchedAt: new Date() } });
          if (click.utmCampaign) {
            await prisma.conversation.updateMany({
              where: { id: conversation.id, acquisitionDetail: null },
              data: { acquisitionDetail: click.utmCampaign.replace(/[-_+]+/g, " ").trim().toLowerCase() },
            });
          }
        }
      } catch (error) {
        console.error("Falha ao ligar clique de anúncio à conversa:", errorSummary(error));
      }
    }

    // Indicação de marcador (link pessoal com "#m-<codigo>", ver src/lib/marcadores.ts) —
    // vale em qualquer mensagem, não só na 1ª: paciente antigo também pode chegar por
    // indicação. Sobrescreve o canal de aquisição na conversa nova. Nunca bloqueia.
    const marcadorCode = !conversation.marcadorId ? extractMarcadorCode(incoming.text) : null;
    if (marcadorCode) {
      try {
        const marcador = await prisma.marcador.findUnique({
          where: { clinicId_code: { clinicId: conversation.clinicId, code: marcadorCode } },
          select: { id: true, name: true, active: true },
        });
        if (marcador?.active) {
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              marcadorId: marcador.id,
              marcadorAt: new Date(),
              ...(isNewConversation ? { acquisitionChannel: MARCADOR_CHANNEL, acquisitionDetail: marcador.name } : {}),
            },
          });
        }
      } catch (error) {
        console.error("Falha ao registrar indicação de marcador:", errorSummary(error));
      }
    }

    if (tagsToPush.length > 0) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { tags: { push: tagsToPush } },
      });
    }
    if (conversation.tags.includes(NO_RESPONSE_TAG)) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { tags: conversation.tags.filter((t) => t !== NO_RESPONSE_TAG) },
      });
    }

    // =========================================================================
    // 2.08 MENSAGEM ATRASADA (src/lib/late-delivery.ts): o número estava desconectado e a
    // fila chegou de uma vez, horas depois. Gravada e etiquetada como qualquer outra, mas
    // nada automático daqui pra baixo (boas-vindas, endereço, convênio, IA, confirmação de
    // lembrete) — fica uma nota pra equipe responder.
    // =========================================================================
    const lateHours = lateDeliveryHours(dataPayload?.messageTimestamp, new Date());
    if (lateHours !== null) {
      await prisma.message.create({
        data: { conversationId: conversation.id, direction: "OUTBOUND", type: "INTERNAL_NOTE", content: lateDeliveryNote(lateHours), status: "SENT" },
      });
      notifyInboxRealtime(conversation.clinicId).catch(() => {});
      await logInbound({ kind: "late_delivery", conversationId: conversation.id, clinicId: conversation.clinicId, lateHours }, "SUCCESS");
      return NextResponse.json({ ok: true, status: "late_delivery" }, { status: 200 });
    }

    // =========================================================================
    // 2.1 MENSAGEM DE BOAS-VINDAS: dispara só na primeira Conversation de verdade
    // desse contato com a clínica (não em toda mensagem, nem em conversa já
    // existente/resolvida — ver isNewConversation em findOrCreateConversation).
    // Como é o cliente que inicia o contato, cai na janela de atendimento de 24h
    // do WhatsApp Business — mensagem livre permitida, sem exigir template
    // pré-aprovado pela Meta.
    // =========================================================================
    const clinic = await prisma.clinic.findUnique({
      where: { id: conversation.clinicId },
      select: {
        tradeName: true,
        welcomeMessageEnabled: true,
        welcomeMessageText: true,
        addressReplyEnabled: true,
        address: true,
        neighborhood: true,
        city: true,
      },
    });

    // Saudação ampliada (07/11): primeiro contato OU volta depois de atendimento finalizado
    // há 6 h+ (src/lib/welcome-message.ts). {{saudacao}} e {{nome}} no texto.
    const nowWelcome = new Date();
    if (
      clinic &&
      shouldSendWelcome({
        enabled: clinic.welcomeMessageEnabled,
        text: clinic.welcomeMessageText,
        isNewConversation,
        previousStatus,
        previousLastMessageAt,
        now: nowWelcome,
      })
    ) {
      const welcomeText = renderWelcome(clinic.welcomeMessageText!.trim(), { name: contact.name ?? "", now: nowWelcome });
      // `await` — sem isso, uma falha silenciosa (timeout, instância caindo) marcava a
      // mensagem como "entregue" mesmo sem o paciente nunca ter recebido nada (bug real
      // encontrado testando a reconexão do TIVDC: a IA seguiu como se o paciente tivesse
      // visto e recusado uma pergunta que na verdade nunca chegou no WhatsApp dele).
      const result = await sendWhatsAppMessage(incoming.phone, welcomeText, "welcome_message.sent", resolvedClinicId);
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          direction: "OUTBOUND",
          content: welcomeText,
          status: result.success ? "DELIVERED" : "FAILED",
        },
      });
    }

    // Endereço automático: "onde fica?" → endereço + Maps, no máximo 1x a cada 12 h.
    if (clinic?.addressReplyEnabled && clinic.address && !conversation.aiEnabled) {
      const lastAddress = await prisma.message.findFirst({
        where: { conversationId: conversation.id, direction: "OUTBOUND", content: { startsWith: "📍 Nosso endereço" } },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      if (shouldSendAddressReply({ enabled: true, message: incoming.text, lastAddressReplyAt: lastAddress?.createdAt ?? null, now: nowWelcome })) {
        const text = addressReply(clinic);
        const result = await sendWhatsAppMessage(incoming.phone, text, "address_reply.sent", resolvedClinicId);
        await prisma.message.create({
          data: { conversationId: conversation.id, direction: "OUTBOUND", content: text, status: result.success ? "DELIVERED" : "FAILED" },
        });
      }
    }

    // Convênios aceitos: "vocês aceitam Unimed?" → lista cadastrada em Ações da IA, no máximo
    // 1x a cada 12 h. Falha aqui (tabela, envio) nunca derruba o recebimento da mensagem.
    if (!conversation.aiEnabled && incoming.text) {
      try {
        const insurance = await prisma.clinicInsuranceSettings.findUnique({ where: { clinicId: conversation.clinicId } });
        if (insurance?.enabled && insurance.accepted.length > 0) {
          const lastInsurance = await prisma.message.findFirst({
            where: { conversationId: conversation.id, direction: "OUTBOUND", content: { startsWith: INSURANCE_REPLY_PREFIX } },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true },
          });
          if (shouldSendInsuranceReply({ enabled: true, accepted: insurance.accepted, message: incoming.text, lastReplyAt: lastInsurance?.createdAt ?? null, now: nowWelcome })) {
            const text = insuranceReply({ accepted: insurance.accepted, mentioned: findMentionedInsurance(incoming.text, insurance.accepted), note: insurance.note ?? "" });
            const result = await sendWhatsAppMessage(incoming.phone, text, "insurance_reply.sent", resolvedClinicId);
            await prisma.message.create({
              data: { conversationId: conversation.id, direction: "OUTBOUND", content: text, status: result.success ? "DELIVERED" : "FAILED" },
            });
          }
        }
      } catch (error) {
        console.error("[convênios] resposta automática falhou:", errorSummary(error));
      }
    }

    // =========================================================================
    // 2.2 ATENDENTE DE IA: consentimento (LGPD) -> escalação -> resposta gerada.
    // Só entra em jogo se a clínica tiver AiAttendantConfig ativo (ver
    // src/lib/ai-attendant.ts). Enquanto isso não acontecer, `aiHandled` fica
    // false e a mensagem cai no fluxo de automação por keyword de sempre.
    //
    // Exceção: leads de prospecção MSP (ver msp-lead-outreach.ts) e leads de parceria
    // do marketplace (ver ai-lead-outreach.ts) respondem por esse MESMO número da
    // TIVDC, que tem IA de suporte ativa (abre chamado no GLPI pra problema técnico).
    // Sem essa checagem, o primeiro "sim" de um lead comercial dispararia o disclosure
    // de consentimento de IA e, se aceito, a IA tentaria tratar a conversa como chamado
    // de suporte — confuso pra quem só respondeu uma mensagem de prospecção/parceria.
    // Marca a conversa como comercial (tag) e deixa 100% com o atendente humano, sem
    // passar pelo fluxo de IA.
    // =========================================================================
    let aiHandled = false;
    const aiConfig = clinic ? await getAiAttendantConfig(conversation.clinicId) : null;
    const isMspLeadReply = aiConfig ? await isKnownMspLeadPhone(contact.phone ?? incoming.phone) : false;
    const isPartnerLeadReply = aiConfig && !isMspLeadReply ? await isKnownPartnerLeadPhone(contact.phone ?? incoming.phone) : false;
    const clinicName = clinic?.tradeName ?? "nossa clínica";

    if (isMspLeadReply && !conversation.tags.includes(MSP_LEAD_TAG)) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { tags: { push: MSP_LEAD_TAG } },
      });
    }
    if (isPartnerLeadReply && !conversation.tags.includes(PARTNER_LEAD_TAG)) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { tags: { push: PARTNER_LEAD_TAG } },
      });
    }

    if (aiConfig && !isMspLeadReply && !isPartnerLeadReply) {
      if (conversation.aiConsentStatus === "NOT_ASKED") {
        const disclosure = buildAiDisclosureMessage(clinicName, aiConfig.assistantName);
        // `await` — ver nota em "welcome_message.sent" acima: sem isso, um envio que falha
        // (ex: timeout) ainda marcava aiConsentStatus como PENDING e a próxima resposta do
        // paciente virava "recusa" de consentimento sem ele nunca ter visto a pergunta.
        const result = await sendWhatsAppMessage(incoming.phone, disclosure, "ai_attendant.disclosure_sent", resolvedClinicId);
        await prisma.message.create({
          data: { conversationId: conversation.id, direction: "OUTBOUND", content: disclosure, status: result.success ? "DELIVERED" : "FAILED" },
        });
        // Só avança pra PENDING (aguardando resposta de consentimento) se o envio realmente
        // saiu — se falhou, mantém NOT_ASKED pra tentar de novo na próxima mensagem do paciente.
        if (result.success) {
          await prisma.conversation.update({ where: { id: conversation.id }, data: { aiConsentStatus: "PENDING" } });
        }
        aiHandled = true;
      } else if (conversation.aiConsentStatus === "PENDING") {
        // Ambíguo conta como recusa: consentimento LGPD precisa ser uma afirmação
        // inequívoca, nunca presumido. A conversa segue no fluxo humano normal.
        const consent = parseConsentReply(incoming.text);
        if (consent === "ACCEPTED") {
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: { aiConsentStatus: "ACCEPTED", aiEnabled: true },
          });
          const result = await sendWhatsAppMessage(incoming.phone, AI_CONSENT_ACCEPTED_REPLY, "ai_attendant.consent_accepted", resolvedClinicId);
          await prisma.message.create({
            data: { conversationId: conversation.id, direction: "OUTBOUND", content: AI_CONSENT_ACCEPTED_REPLY, status: result.success ? "DELIVERED" : "FAILED" },
          });
        } else {
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: { aiConsentStatus: "DECLINED", aiEnabled: false },
          });
        }
        aiHandled = true;
      } else if (conversation.aiEnabled) {
        const escalationReason = matchEscalationTrigger(incoming.text);
        if (escalationReason) {
          await prisma.conversation.update({ where: { id: conversation.id }, data: { aiEnabled: false } });
          const result = await sendWhatsAppMessage(incoming.phone, AI_HANDOFF_MESSAGE, "ai_attendant.escalated", resolvedClinicId);
          await prisma.message.create({
            data: { conversationId: conversation.id, direction: "OUTBOUND", content: AI_HANDOFF_MESSAGE, status: result.success ? "DELIVERED" : "FAILED" },
          });
          await prisma.aiInteractionLog.create({
            data: { conversationId: conversation.id, userMessage: incoming.text, escalated: true, escalationReason },
          });
          await logAiAction({ clinicId: conversation.clinicId, conversationId: conversation.id, kind: "AI_ESCALATED", summary: escalationReason });
        } else {
          // Espera o paciente terminar de escrever (src/lib/ai-reply-wait.ts): só a última
          // mensagem da sequência responde, e nada sai se a recepção assumiu na espera.
          // Consentimento e escalação acima continuam na hora.
          const keyId = incoming.keyId ?? null;
          after(async () => {
            try {
              await new Promise((resolve) => setTimeout(resolve, AI_REPLY_WAIT_MS));
              const [latest, current] = await Promise.all([
                prisma.message.findFirst({
                  // Qualquer direção: resposta digitada no celular da clínica não desliga a IA,
                  // mas entra aqui como OUTBOUND e passa a ser a última.
                  where: { conversationId: conversation.id, type: { not: "INTERNAL_NOTE" } },
                  orderBy: { createdAt: "desc" },
                  select: { whatsappKeyId: true },
                }),
                prisma.conversation.findUnique({ where: { id: conversation.id }, select: { aiEnabled: true } }),
              ]);
              if (!shouldAiReplyAfterWait({ keyId, latestKeyId: latest?.whatsappKeyId, aiEnabled: !!current?.aiEnabled })) return;
              const reply = await generateAiReply(conversation.id, clinicName, aiConfig.instructions, conversation.clinicId, aiConfig.bannedTerms);
              if (reply.text) {
                const result = await sendWhatsAppMessage(incoming.phone, reply.text, "ai_attendant.replied", resolvedClinicId);
                await prisma.message.create({
                  data: { conversationId: conversation.id, direction: "OUTBOUND", content: reply.text, status: result.success ? "DELIVERED" : "FAILED" },
                });
                await prisma.aiInteractionLog.create({
                  data: { conversationId: conversation.id, userMessage: incoming.text, aiResponse: reply.text },
                });
                const rewritten = reply.firstBlock
                  ? ` (reescrita: a 1ª resposta tinha ${CLINICAL_CLAIM_LABELS[reply.firstBlock]})`
                  : reply.bannedRewritten
                    ? " (reescrita: a 1ª resposta tinha termo que a clínica não usa)"
                    : "";
                await logAiAction({ clinicId: conversation.clinicId, conversationId: conversation.id, kind: "AI_REPLIED", summary: `${incoming.text}${rewritten}` });
              } else {
                // Falha ao gerar resposta (sem API key, erro da OpenAI etc) ou resposta barrada
                // pela trava clínica mesmo depois de reescrita: escala pra humano em vez de
                // deixar o paciente sem nenhuma resposta.
                const failReason = reply.finalBlock
                  ? `Resposta da IA barrada: ${CLINICAL_CLAIM_LABELS[reply.finalBlock]}`
                  : reply.bannedBlock
                    ? "Resposta da IA barrada: termo que a clínica não usa"
                    : "Falha ao gerar resposta da IA";
                await prisma.conversation.update({ where: { id: conversation.id }, data: { aiEnabled: false } });
                const result = await sendWhatsAppMessage(incoming.phone, AI_HANDOFF_MESSAGE, "ai_attendant.failed_escalated", resolvedClinicId);
                await prisma.message.create({
                  data: { conversationId: conversation.id, direction: "OUTBOUND", content: AI_HANDOFF_MESSAGE, status: result.success ? "DELIVERED" : "FAILED" },
                });
                await prisma.aiInteractionLog.create({
                  data: { conversationId: conversation.id, userMessage: incoming.text, escalated: true, escalationReason: failReason },
                });
                await logAiAction({ clinicId: conversation.clinicId, conversationId: conversation.id, kind: "AI_ESCALATED", summary: failReason });
              }
            } catch (error) {
              console.error("[atendente IA] resposta depois da espera falhou:", errorSummary(error));
            }
          });
        }
        aiHandled = true;
      }
    }

    // Lara da campanha (src/lib/campaign-ai.ts): IA discreta só para quem respondeu a uma
    // campanha com "Lara responde" ligado. Não roda junto com o atendente de IA da clínica.
    if (!aiHandled && clinic && !isMspLeadReply && !isPartnerLeadReply) {
      aiHandled = await replyCampaignAi({
        conversationId: conversation.id,
        clinicId: conversation.clinicId,
        phone: incoming.phone,
        text: incoming.text ?? "",
        hasMedia: !!incoming.media,
        aiAttendantActive: !!aiConfig,
        conversationAiEnabled: conversation.aiEnabled,
      });
    }

    if (!aiHandled && incoming.text) {
      // Só as palavras-chave desta clínica; não responde por cima do atendente nem repete
      // a mesma resposta em 12 h (src/lib/chat-automation-match.ts).
      const activeAutomations = await prisma.chatAutomation.findMany({
        where: { clinicId: conversation.clinicId, active: true },
      });
      const recentOutbound = activeAutomations.length
        ? (
            await prisma.message.findMany({
              where: { conversationId: conversation.id, direction: "OUTBOUND", createdAt: { gte: new Date(Date.now() - CHAT_AUTOMATION_COOLDOWN_MS) } },
              select: { content: true },
              take: 50,
            })
          ).map((m) => m.content ?? "")
        : [];
      const matchedAutomation = pickChatAutomation({
        text: incoming.text,
        automations: activeAutomations,
        assigned: !!conversation.assignedUserId,
        recentOutbound,
      });

      if (matchedAutomation) {
        const result = await sendWhatsAppMessage(incoming.phone, matchedAutomation.responseText, "chat_automation.triggered", resolvedClinicId);
        await prisma.message.create({
          data: {
            conversationId: conversation.id,
            direction: "OUTBOUND",
            content: matchedAutomation.responseText,
            status: result.success ? "DELIVERED" : "FAILED",
          },
        });
      }
    }

    notifyInboxRealtime(conversation.clinicId).catch(() => {});
  }

  // =========================================================================
  // 3. TRATAMENTO DE COMANDOS DO PACIENTE (1 - CONFIRMAR / 2 - CANCELAR / 3 - REMARCAR)
  // =========================================================================
  // Só interpreta como comando de confirmação se a ÚLTIMA mensagem NOSSA nessa
  // conversa foi de fato um pedido de confirmação — bug real (relatado com print):
  // paciente respondia "Sim" pra uma pergunta qualquer da atendente no meio de uma
  // conversa manual e o sistema mandava a confirmação automática por cima, sem
  // nenhuma relação com o que estava sendo conversado.
  const lastOutbound = conversation
    ? await prisma.message.findFirst({
        where: { conversationId: conversation.id, direction: "OUTBOUND", type: { not: "INTERNAL_NOTE" } },
        orderBy: { createdAt: "desc" },
        select: { content: true },
      })
    : null;
  const isConfirmationContext = wasSentConfirmationPrompt(lastOutbound?.content);

  // Resposta SIM/NÃO a uma oferta de vaga da lista de espera (src/lib/slot-offer-server.ts).
  if (!isConfirmationContext && conversation && (await handleSlotOfferReply(conversation.clinicId, incoming.phone, incoming.text, conversation.id).catch(() => false))) {
    notifyInboxRealtime(conversation.clinicId).catch(() => {});
    await logInbound({ phone: incoming.phone, text: incoming.text, reason: "resposta à oferta de vaga" }, "SUCCESS");
    return NextResponse.json({ ok: true, status: "slot_offer_reply" }, { status: 200 });
  }

  // "Número errado" vem ANTES de sim/não: o "não" de quem não é o paciente não pode
  // cancelar consulta. Marca a conversa, tira de campanhas e avisa a recepção.
  if (isConfirmationContext && conversation && isWrongNumberReply(incoming.text)) {
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { assignedUserId: null, status: "OPEN", tags: conversation.tags.includes(WRONG_NUMBER_TAG) ? conversation.tags : [...conversation.tags, WRONG_NUMBER_TAG] },
    });
    await prisma.contact.updateMany({ where: { phone: incoming.phone, optedOutOfBroadcastsAt: null }, data: { optedOutOfBroadcastsAt: new Date() } });
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        type: "INTERNAL_NOTE",
        content: "📵 Quem recebeu o lembrete disse que este número não é do paciente. Corrija o telefone no sistema da clínica e tire a tag \"📵 Número errado\" — enquanto ela estiver aqui, o lembrete não vai para este número.",
        status: "SENT",
      },
    });
    const ackText = "Obrigado por avisar, e desculpe o incômodo! Vamos corrigir o cadastro e você não receberá mais essas mensagens.";
    const ack = await sendWhatsAppMessage(incoming.phone, ackText, "appointment.wrong_number_ack", resolvedClinicId);
    await prisma.message.create({
      data: { conversationId: conversation.id, direction: "OUTBOUND", content: ackText, status: ack.success ? "DELIVERED" : "FAILED" },
    });
    notifyInboxRealtime(conversation.clinicId).catch(() => {});
    await logInbound({ phone: incoming.phone, text: incoming.text, reason: "Número errado" }, "SUCCESS");
    return NextResponse.json({ ok: true, status: "wrong_number" }, { status: 200 });
  }

  let newStatus: AppointmentStatus | null = isConfirmationContext ? resolveStatusFromReply(incoming.text) : null;
  let rescheduleRequested = Boolean(!newStatus && isConfirmationContext && isRescheduleReply(incoming.text));
  let classifiedByAi = false;
  let aiCancelReview = false;

  // Function calling fluido (item 6 do roadmap): o match determinístico acima só
  // reconhece uma lista fixa de frases (ver appointment-reply.ts) — qualquer coisa
  // fora dela (ex: "não vou poder ir amanhã, pode ser sexta?") caía direto pro
  // atendimento manual, mesmo com intenção óbvia. Só roda depois do match
  // determinístico falhar, então "1"/"sim"/"não" nunca geram custo de IA.
  // "Executiva": a ação decidida aqui é executada de verdade (confirma/cancela o
  // agendamento), sem revisão humana antes — ver aviso de auditoria abaixo.
  if (isConfirmationContext && !newStatus && !rescheduleRequested) {
    const aiAction = await classifyAppointmentReply(
      incoming.text,
      lastOutbound?.content,
      conversation ? await privacyForConversation(conversation.id) : {},
    );
    if (aiAction === "CONFIRMED") {
      newStatus = aiAction;
      classifiedByAi = true;
    } else if (aiAction === "CANCELLED") {
      // Auditoria de saúde (19/10): cancelamento entendido pela IA NÃO cancela sozinho —
      // um erro aqui faz o paciente perder a consulta. Vai pra recepção confirmar.
      aiCancelReview = true;
    } else if (aiAction === "RESCHEDULE") {
      rescheduleRequested = true;
      classifiedByAi = true;
    }
  }

  if (aiCancelReview && conversation) {
    await logAiAction({ clinicId: conversation.clinicId, conversationId: conversation.id, kind: "AI_ESCALATED", summary: `Cancelamento para revisão da recepção: ${incoming.text}` });
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        type: "INTERNAL_NOTE",
        content: `🤖 IA entendeu que o paciente quer CANCELAR: "${incoming.text}" — confirme com ele e cancele na agenda (nada foi cancelado automaticamente).`,
        status: "SENT",
      },
    });
    await prisma.conversation.update({ where: { id: conversation.id }, data: { assignedUserId: null, status: "OPEN" } });
    const ackText = "Recebemos sua mensagem! Nossa equipe vai falar com você em instantes para confirmar.";
    const ack = await sendWhatsAppMessage(incoming.phone, ackText, "appointment.cancel_review_ack", resolvedClinicId);
    await prisma.message.create({
      data: { conversationId: conversation.id, direction: "OUTBOUND", content: ackText, status: ack.success ? "DELIVERED" : "FAILED" },
    });
    notifyInboxRealtime(conversation.clinicId).catch(() => {});
    await logInbound({ phone: incoming.phone, text: incoming.text, reason: "IA entendeu cancelamento — revisão da recepção" }, "SUCCESS");
    return NextResponse.json({ ok: true, status: "cancel_review" }, { status: 200 });
  }

  // "Remarcar" não muda o status do agendamento (não temos automação de
  // reagendar sozinho) — só desatribui a conversa (some pra "Não Atribuídas")
  // pra alguém assumir e remarcar na mão, e avisa o paciente que entendeu.
  if (rescheduleRequested) {
    if (conversation) {
      await recordBridgeReminderResponse(conversation.clinicId, incoming.phone, "RESCHEDULE");
      if (classifiedByAi) {
        await logAiAction({ clinicId: conversation.clinicId, conversationId: conversation.id, kind: "APPT_RESCHEDULE", summary: incoming.text });
      }
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          direction: "OUTBOUND",
          type: "INTERNAL_NOTE",
          content: classifiedByAi
            ? `🤖 IA interpretou como pedido de remarcação: "${incoming.text}"`
            : "🔄 Paciente pediu para remarcar a consulta via WhatsApp.",
          status: "SENT",
        },
      });
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { assignedUserId: null, status: "OPEN", tags: nextTagsForOutcome(conversation.tags, RESCHEDULED_TAG) },
      });
      const ackText = "Entendido! Nossa equipe vai entrar em contato em breve pra reagendar sua consulta. 😊";
      try {
        await sendWhatsAppMessage(incoming.phone, ackText, "appointment.reschedule_ack", resolvedClinicId);
        // Sem isso, o texto de verdade mandado ao paciente só aparecia no WhatsApp
        // em si (web/celular) — na plataforma só existia a nota interna acima,
        // resumida, nunca a mensagem real (bug real relatado por atendente).
        await prisma.message.create({
          data: { conversationId: conversation.id, direction: "OUTBOUND", content: ackText, status: "DELIVERED" },
        });
      } catch (error) {
        console.error("Falha ao enviar confirmação de remarcação:", errorSummary(error));
      }
      notifyInboxRealtime(conversation.clinicId).catch(() => {});
    }
    await logInbound(
      { phone: incoming.phone, text: incoming.text, reason: "paciente pediu remarcação" },
      conversation ? "SUCCESS" : "FAILED"
    );
    return NextResponse.json(
      { ok: true, status: conversation ? "reschedule_requested" : "no_active_conversation" },
      { status: 200 }
    );
  }

  if (!newStatus) {
    await logInbound(
      {
        phone: incoming.phone,
        text: incoming.text,
        conversationId: conversation?.id ?? null,
        clinicId: conversation?.clinicId ?? null,
        instanceNameFromPayload: instanceNameFromPayload ?? null,
        resolvedViaDedicatedInstance: Boolean(resolvedClinicId),
        reason: conversation ? "mensagem de chat recebida no inbox" : "sem clínica resolvida — só logado",
      },
      conversation ? "SUCCESS" : "IGNORED"
    );
    return NextResponse.json({ ok: true, status: "chat_message_received" }, { status: 200 });
  }

  // Grava no lembrete D-1 do bridge ANTES de procurar Appointment nosso — bug real
  // (out/2026): paciente com agendamento antigo no painel caía no ramo de baixo e a
  // resposta nunca era gravada, inflando "Sem Retorno" no relatório. Só casa lembrete
  // do bridge sem resposta dos últimos 4 dias, então é inofensivo pro marketplace.
  if (conversation) {
    await recordBridgeReminderResponse(conversation.clinicId, incoming.phone, newStatus === "CONFIRMED" ? "CONFIRMED" : "CANCELLED");
  }

  const phoneDigits = formatToWhatsAppNumber(incoming.phone);
  const phoneSuffix = phoneDigits.slice(-11);

  const appointment = await prisma.appointment.findFirst({
    where: {
      patientPhone: { endsWith: phoneSuffix },
      status: { in: ["PENDING", "CONFIRMED"] },
      // A resposta chegou numa conversa de UMA clínica: só mexe em agendamento dela.
      // Sem conversa (nenhuma clínica resolvida) mantém a busca global de antes.
      ...(conversation ? { clinicProcedure: { clinicId: conversation.clinicId } } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: { clinicProcedure: { include: { clinic: true, procedure: true } } },
  });

  if (!appointment) {
    // Sem Appointment nosso — comum pra agendamento que veio da agenda do bridge
    // (lembrete D-1 automático, ver dispatchBridgeReminders), marcado direto na
    // recepção sem passar pelo nosso fluxo de agendamento. Mesmo assim registra
    // a resposta na conversa pra atendente ver e agir manualmente — não dá pra
    // atualizar de volta o Firebird, o bridge hoje só insere, nunca atualiza.
    if (conversation) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { tags: nextTagsForOutcome(conversation.tags, newStatus === "CONFIRMED" ? CONFIRMED_TAG : CANCELLED_TAG) },
      });
      const aiSuffix = classifiedByAi ? ` (interpretado pela IA a partir de: "${incoming.text}")` : "";
      const noteText =
        newStatus === "CONFIRMED"
          ? `✅ Paciente confirmou presença via WhatsApp (resposta ao lembrete).${aiSuffix}`
          : `❌ Paciente avisou que não vai comparecer / quer cancelar (resposta ao lembrete).${aiSuffix}`;
      await prisma.message.create({
        data: { conversationId: conversation.id, direction: "OUTBOUND", type: "INTERNAL_NOTE", content: noteText, status: "SENT" },
      });
      if (classifiedByAi) {
        await logAiAction({
          clinicId: conversation.clinicId,
          conversationId: conversation.id,
          kind: newStatus === "CONFIRMED" ? "APPT_CONFIRMED" : "APPT_CANCELLED",
          summary: incoming.text,
        });
      }
      // Confirmado: manda endereço + políticas de prazo/pagamento (mesmo texto
      // que entra depois da confirmação de agendamento feito pelo bridge, ver
      // hospital-bridge.ts) — não a confirmação genérica de antes.
      let ackText = "Entendido, obrigado por avisar! Se quiser remarcar, é só chamar por aqui.";
      if (newStatus === "CONFIRMED") {
        const ackClinic = await prisma.clinic.findUnique({ where: { id: conversation.clinicId } });
        ackText = buildBridgeConfirmationFollowUp({
          address: ackClinic?.address ?? null,
          neighborhood: ackClinic?.neighborhood ?? null,
          city: ackClinic?.city ?? null,
        });
      }
      // Com `await` — ver nota mais abaixo sobre fire-and-forget não sobreviver
      // ao encerramento da função serverless na Vercel.
      try {
        await sendWhatsAppMessage(incoming.phone, ackText, "appointment.bridge_reply_ack", resolvedClinicId);
        // Sem isso, o texto real só aparecia no WhatsApp em si — na plataforma só
        // existia a nota interna acima, resumida (bug real relatado por atendente).
        await prisma.message.create({
          data: { conversationId: conversation.id, direction: "OUTBOUND", content: ackText, status: "DELIVERED" },
        });
        // Fecha a conversa quando o fluxo automático de confirmação termina aqui —
        // sem isso ela ficava OPEN pra sempre e o cron de sem-retorno (24h depois)
        // marcava "⏳ Sem retorno do paciente" numa conversa que já tinha sido
        // atendida de ponta a ponta pelo automático (bug real relatado pela clínica).
        if (newStatus === "CONFIRMED") {
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: { status: "RESOLVED", resolvedAt: new Date(), resolutionReason: "CONFIRMACAO_AGENDA" },
          });
        }
      } catch (error) {
        console.error("Falha ao enviar confirmação de resposta ao lembrete (bridge):", errorSummary(error));
      }
      notifyInboxRealtime(conversation.clinicId).catch(() => {});
    }
    await logInbound(
      { phone: incoming.phone, text: incoming.text, reason: "nenhum agendamento ativo encontrado para este número" },
      conversation ? "SUCCESS" : "FAILED"
    );
    return NextResponse.json(
      { ok: true, status: conversation ? "no_appointment_but_noted" : "no_active_appointment" },
      { status: 200 }
    );
  }

  const updated = await prisma.appointment.update({
    where: { id: appointment.id },
    data: { status: newStatus },
    include: { clinicProcedure: { include: { clinic: true, procedure: true } } },
  });
  if (newStatus === "CANCELLED") {
    after(() => startSlotOfferForItem(updated.clinicProcedure.clinicId, { source: "LOCAL", externalId: updated.id, date: updated.date.toISOString().slice(0, 10), phone: incoming.phone }));
  }

  await logInbound(
    { phone: incoming.phone, text: incoming.text, appointmentId: appointment.id, newStatus },
    "SUCCESS"
  );

  // Ação decidida pela IA (não bateu com nenhuma frase da lista fixa, ver
  // classifyAppointmentReply) muda o status do agendamento de verdade, sem
  // revisão humana antes — registra nota interna pra atendente conseguir
  // auditar o motivo caso o paciente reclame depois.
  if (classifiedByAi && conversation) {
    await logAiAction({
      clinicId: conversation.clinicId,
      conversationId: conversation.id,
      kind: newStatus === "CONFIRMED" ? "APPT_CONFIRMED" : "APPT_CANCELLED",
      summary: incoming.text,
    });
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        type: "INTERNAL_NOTE",
        content: `🤖 IA interpretou a resposta do paciente ("${incoming.text}") como ${
          newStatus === "CONFIRMED" ? "confirmação de presença" : "cancelamento"
        } e atualizou o agendamento automaticamente.`,
        status: "SENT",
      },
    });
  }

  // Mesma tag de resultado da conversa pros 2 outros fluxos (sem Appointment
  // nosso / pedido de remarcação, ver acima) — cobre CONFIRMED e CANCELLED num
  // lugar só, antes de ramificar em bridge/marketplace logo abaixo. CONFIRMED
  // também finaliza o atendimento aqui (pedido explícito do usuário, 2026-10-01)
  // — antes só o ramo "isBridgeAppointment" resolvia (ver abaixo), agendamento
  // confirmado da plataforma (não-bridge) ficava OPEN pra sempre, igual ao
  // mesmo bug já corrigido no ramo "sem Appointment nosso" mais acima.
  if (conversation) {
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        tags: nextTagsForOutcome(conversation.tags, newStatus === "CONFIRMED" ? CONFIRMED_TAG : CANCELLED_TAG),
        ...(newStatus === "CONFIRMED" ? { status: "RESOLVED", resolvedAt: new Date(), resolutionReason: "CONFIRMACAO_AGENDA" } : {}),
      },
    });
  }

  // Se confirmado com "1" ou "SIM": agendamento de origem bridge (ver o marcador
  // "(Bridge)" gravado no nome do procedimento em hospital-bridge.ts) não tem
  // Guia/QR Code — manda endereço + políticas em vez da confirmação do
  // marketplace, que citaria um comprovante que não existe pra esse caso.
  // Com `await` em ambos os ramos — sem esperar, a função serverless da Vercel
  // pode encerrar antes do envio em segundo plano terminar (confirmado em
  // produção com a confirmação do bridge: ver hospital-bridge.ts).
  const isBridgeAppointment = updated.clinicProcedure.procedure.name.endsWith("(Bridge)");
  if (newStatus === "CONFIRMED") {
    try {
      if (isBridgeAppointment) {
        const followUp = buildBridgeConfirmationFollowUp({
          address: updated.clinicProcedure.clinic.address,
          neighborhood: updated.clinicProcedure.clinic.neighborhood,
          city: updated.clinicProcedure.clinic.city,
        });
        await sendWhatsAppMessage(updated.patientPhone, followUp, "appointment.bridge_confirmation_followup", resolvedClinicId);
        // Sem isso, o texto real só aparecia no WhatsApp em si, nunca na plataforma
        // (bug real relatado por atendente).
        if (conversation) {
          await prisma.message.create({
            data: { conversationId: conversation.id, direction: "OUTBOUND", content: followUp, status: "DELIVERED" },
          });
          // Finalização já aconteceu no bloco compartilhado acima (tags/status de
          // CONFIRMED) — não repete aqui.
        }

        // Fecha o ciclo no sistema real da clínica (Firebird) — testado com um
        // agendamento de mentira antes de liberar (ver nota em
        // hospital-bridge.ts sobre o risco dos triggers de reserva). Sem
        // NUMERO nas notes (não deveria acontecer pra agendamento de origem
        // bridge, mas por segurança) ou falha no Firebird, não derruba a
        // confirmação — só fica sem refletir na tela da recepção.
        // Com `await` — mesmo motivo de sempre (fire-and-forget não sobrevive
        // ao encerramento da função serverless na Vercel, ver commits anteriores).
        const numero = extractBridgeNumeroFromNotes(updated.notes);
        if (numero) {
          let confirmedInFirebird = false;
          try {
            await confirmBridgeAppointment(updated.clinicProcedure.clinicId, numero);
            confirmedInFirebird = true;
          } catch (error) {
            console.error("Falha ao confirmar agendamento no Firebird (bridge):", errorSummary(error));
          }

          // Risco conhecido (documentado no index.js do bridge da Urolaser): os
          // triggers de reserva de horário deles disparam em QUALQUER UPDATE em
          // MARCACAO, inclusive esse só de CONFIRMADO — visto na prática o
          // agendamento sumir da agenda do dia depois dessa chamada. Não dá pra
          // evitar sem parar de sincronizar de vez (decisão consciente de manter
          // tentando), então só confere e avisa a atendente pra ligar na clínica
          // antes que o paciente chegue achando que está tudo certo.
          const dateIso = updated.date.toISOString().slice(0, 10);
          const persisted =
            confirmedInFirebird && (await verifyBridgeAppointmentPersisted(updated.clinicProcedure.clinicId, dateIso, numero));
          if (!persisted && conversation) {
            await prisma.message.create({
              data: {
                conversationId: conversation.id,
                direction: "OUTBOUND",
                type: "INTERNAL_NOTE",
                content: `⚠️ ATENÇÃO: o paciente confirmou, mas o agendamento (NUMERO ${numero}) não aparece mais na agenda do sistema da clínica — pode ter sido corrompido ao sincronizar a confirmação. Ligue pra recepção e confirme o horário manualmente antes que o paciente compareça.`,
                status: "SENT",
              },
            });
            notifyInboxRealtime(updated.clinicProcedure.clinicId).catch(() => {});
          }
        }
      } else {
        await sendAppointmentConfirmation(updated, conversation?.id);
      }
    } catch (error) {
      console.error("Falha ao enviar confirmação com Guia QR Code:", errorSummary(error));
    }
  } else if (newStatus === "CANCELLED") {
    const cancelMsg = `Olá ${updated.patientName}! Seu agendamento para ${updated.clinicProcedure.procedure.name} na ${updated.clinicProcedure.clinic.tradeName} foi cancelado com sucesso. Caso precise remarcar, acesse nosso site!`;
    try {
      await sendWhatsAppMessage(updated.patientPhone, cancelMsg, "appointment.cancelled.ack", resolvedClinicId);
      if (conversation) {
        await prisma.message.create({
          data: { conversationId: conversation.id, direction: "OUTBOUND", content: cancelMsg, status: "DELIVERED" },
        });
      }
    } catch (error) {
      console.error("Falha ao enviar confirmação de cancelamento:", errorSummary(error));
    }
  }

  return NextResponse.json({ ok: true, status: newStatus }, { status: 200 });
}
