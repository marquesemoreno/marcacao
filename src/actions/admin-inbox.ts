"use server";

import { NoticeError } from "@/lib/notice";
import { finalizedTake } from "@/lib/finalized-page";
import { CONTACT_WITH_PROFILES, profileOf, upsertProfile } from "@/lib/contact-profile";
import { getAttendantLoad } from "@/lib/attendant-load-server";

import { parseNewContactExtra, type NewContactExtra } from "@/lib/new-contact-extra";
import { revalidatePath } from "next/cache";
import { ConversationStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/session";
import { recordSupportAccess } from "@/lib/access-log-server";
import { assertCanSendText, dispatchOutboundText, requireWhatsAppPhone } from "@/lib/outbound-dispatch";
import { whatsappService, sendWhatsAppMedia, sendWhatsAppAudio, sendWhatsAppContact, sendWhatsAppReaction, formatToWhatsAppNumber, isValidWhatsAppNumber, fetchWhatsAppProfilePicture, editWhatsAppMessage, deleteWhatsAppMessageForEveryone, type QuotedMessageRef } from "@/lib/whatsapp";
import { BUDGET_SENT_TAG, SCHEDULED_TAG } from "@/lib/conversation-tags";
import { canEditMessage, canDeleteMessage } from "@/lib/message-edit";
import { hasHospitalBridgeIntegration, fetchBridgeProcedures, fetchBridgeDoctors, fetchBridgeAgenda, fetchBridgeConvenios, fetchBridgePatients, adaptBridgeProcedureToPlainItem } from "@/lib/hospital-bridge";
import { toPlainClinicProcedureItem } from "@/lib/serialize";
import { departmentToDb, funnelStageToDb, toChatContact, toChatMessage } from "@/lib/chat-crm-adapters";
import { attachSignedUrls, uploadWhatsAppMedia, getSignedMediaUrl, downloadWhatsAppMedia, formatDuration } from "@/lib/whatsapp-media";
import { transcribeAudio } from "@/lib/ai-transcription";
import { generateReplySuggestions } from "@/lib/ai-copilot";
import { formatFileSize, formatPhone, formatCurrency } from "@/lib/format";
import { createGlpiTicket, buildGlpiTicketUrl, listGlpiEntities } from "@/lib/glpi";
import { notifyInboxRealtime } from "@/lib/supabase-server";
import { isTeamQueueUser, formatAgentDisplayName } from "@/lib/team-queue";
import { assignmentSeenAtFor } from "@/lib/conversation-assignment";
import { getAiAttendantConfig } from "@/lib/ai-attendant";
import { analyzeConversationQuality } from "@/lib/conversation-quality";
import { extractInvoiceData, type InvoiceData } from "@/lib/invoice-extraction";
import { privacyForConversation } from "@/lib/ai-privacy-context";
import { processDocumentMessage } from "@/lib/documents/document-processor";
import { validateExtractedDocument, type DocumentReviewData } from "@/lib/documents/document-validator";
import { mentionsInvoiceRequest } from "@/lib/chat-messages";
import type { Department, FunnelStage, InboxFilter } from "@/types/chat-crm";
import { sortContactsNamedFirst } from "@/lib/contact-sort";
import { canAssignTo } from "@/lib/assignment-scope";
import {
  sendMessageSchema,
  updateTagsSchema,
} from "@/lib/schemas/inbox";

const ALLOWED_MEDIA_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
const MAX_MEDIA_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB — mesma ordem de grandeza do limite de mídia do WhatsApp
const MESSAGE_PAGE_SIZE = 50;
const CONTACT_PHOTO_CACHE_DAYS = 30;

const ACTIVE_STATUSES: ConversationStatus[] = [ConversationStatus.OPEN, ConversationStatus.PENDING];

/** Uma linha por contato cadastrado em qualquer clínica — usado na aba "Contatos"
 * do admin pra buscar por nome/telefone/CPF e ver de qual clínica é. */
export async function listAllContactsAdmin(search?: string) {
  await requireAdminSession();

  const conversations = await prisma.conversation.findMany({
    where: search
      ? {
          contact: {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { phone: { contains: search } },
              { clinicProfiles: { some: { cpf: { contains: search } } } },
            ],
          },
        }
      : {},
    include: { contact: CONTACT_WITH_PROFILES, clinic: { select: { tradeName: true } } },
    orderBy: { contact: { name: "asc" } },
  });

  return conversations.map((conversation) => ({
    conversationId: conversation.id,
    name: conversation.contact.name,
    phone: conversation.contact.phone ?? "",
    cpf: profileOf(conversation.contact, conversation.clinicId).cpf,
    status: conversation.status,
    clinicName: conversation.clinic.tradeName,
  }));
}

// Mesmo tamanho de página de CONTACTS_PAGE_SIZE em contacts-app.tsx (arquivo "use server" não exporta constantes).
const ADMIN_CONTACTS_PAGE_SIZE = 50;

/** Uma página da aba "Contatos" do admin: busca e ordena só id/nome/telefone de todos (leve) e
 * só então traz os dados completos da página pedida — antes vinham os ~1.750 contatos de uma
 * vez e a tela paginava no navegador. */
export async function listContactsPageAdmin(search: string | undefined, page: number) {
  await requireAdminSession();
  const where = search
    ? {
        contact: {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search } },
            { clinicProfiles: { some: { cpf: { contains: search } } } },
          ],
        },
      }
    : {};
  const light = await prisma.conversation.findMany({ where, select: { id: true, contact: { select: { name: true, phone: true } } } });
  const sorted = sortContactsNamedFirst(light.map((c) => ({ id: c.id, name: c.contact.name, phone: c.contact.phone })));
  const safePage = Math.max(1, Math.floor(page) || 1);
  const ids = sorted.slice((safePage - 1) * ADMIN_CONTACTS_PAGE_SIZE, safePage * ADMIN_CONTACTS_PAGE_SIZE).map((c) => c.id);

  const conversations = await prisma.conversation.findMany({
    where: { id: { in: ids } },
    include: { contact: CONTACT_WITH_PROFILES, clinic: { select: { tradeName: true } } },
  });
  const byId = new Map(conversations.map((c) => [c.id, c]));
  const rows = ids.flatMap((id) => {
    const conversation = byId.get(id);
    if (!conversation) return [];
    return [
      {
        conversationId: conversation.id,
        name: conversation.contact.name,
        phone: conversation.contact.phone ?? "",
        cpf: profileOf(conversation.contact, conversation.clinicId).cpf,
        status: conversation.status,
        clinicName: conversation.clinic.tradeName,
      },
    ];
  });
  return { rows, total: sorted.length };
}

/** Mirror admin de listForwardTargets (inbox.ts) — sem clínica própria na sessão,
 * a restrição "mesma clínica" vem da clínica da CONVERSA DE ORIGEM. */
export async function listForwardTargetsAdmin(sourceConversationId: string, search?: string) {
  await requireAdminSession();

  const source = await prisma.conversation.findUnique({
    where: { id: sourceConversationId },
    select: { clinicId: true },
  });
  if (!source) throw new NoticeError("Conversa não encontrada");

  const conversations = await prisma.conversation.findMany({
    where: {
      clinicId: source.clinicId,
      id: { not: sourceConversationId },
      ...(search
        ? {
            contact: {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { phone: { contains: search } },
              ],
            },
          }
        : {}),
    },
    include: { contact: CONTACT_WITH_PROFILES },
    orderBy: { contact: { name: "asc" } },
    take: 30,
  });

  return conversations.map((conversation) => ({
    conversationId: conversation.id,
    name: conversation.contact.name,
    phone: conversation.contact.phone ?? "",
  }));
}

/** Mesmo que getChatContact (inbox.ts), para o admin. */
export async function getChatContactAdmin(conversationId: string) {
  const { userId } = await requireAdminSession();
  await recordSupportAccess(userId, conversationId);
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      contact: CONTACT_WITH_PROFILES,
      clinic: { select: { id: true, tradeName: true, businessHours: true } },
      assignedUser: { select: { id: true, name: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 3,
        select: { type: true, content: true, mimeType: true, createdAt: true, direction: true },
      },
    },
  });
  if (!conversation) return null;
  const unreadCount = await prisma.message.count({ where: { conversationId, direction: "INBOUND", readAt: null } });
  return toChatContact({ ...conversation, unreadCount }, userId);
}

export async function listChatContactsAdmin(
  filter: InboxFilter,
  search?: string,
  clinicId?: string,
  /** Só para "finalizadas": quantas trazer (ver finalized-page.ts). */
  limit?: number
) {
  const { userId } = await requireAdminSession();

  // Com busca ativa, ignora o filtro de aba e procura em todas as conversas —
  // ver o mesmo comentário em listConversations (inbox.ts).
  const where = search
    ? { archivedAt: filter === "arquivadas" ? { not: null } : null }
    : filter === "arquivadas"
      ? { archivedAt: { not: null } }
      : filter === "minhas"
        ? { status: { in: ACTIVE_STATUSES }, archivedAt: null }
        : filter === "nao_atribuidas"
          ? { assignedUserId: null, status: { in: ACTIVE_STATUSES }, archivedAt: null }
          : filter === "finalizadas"
            ? { status: ConversationStatus.RESOLVED, archivedAt: null }
            : { status: { in: ACTIVE_STATUSES }, archivedAt: null };
  // "pendentes" cai no mesmo `where` de "todas" acima (não tem branch própria) — o
  // recorte de verdade (só quem está esperando resposta) é o filter em memória depois
  // do fetch, igual à versão clínica em inbox.ts.

  const conversations = await prisma.conversation.findMany({
    where: {
      ...where,
      ...(clinicId ? { clinicId } : {}),
      ...(search
        ? {
            contact: {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { phone: { contains: search } },
                { clinicProfiles: { some: { cpf: { contains: search } } } },
              ],
            },
          }
        : {}),
    },
    include: {
      contact: CONTACT_WITH_PROFILES,
      clinic: { select: { id: true, tradeName: true, businessHours: true } },
      assignedUser: { select: { id: true, name: true } },
      // take: 3 (não 1) — a prévia da lista pula nota interna e mostra a última
      // mensagem de verdade (ver toChatContact em chat-crm-adapters.ts).
      // select explícito (não a linha inteira): essa lista não pagina e é pollada
      // a cada 30s (ver useInboxRealtime) — trazer mediaPath/whatsappKeyId/etc. de
      // 3 mensagens por conversa, pra TODAS as conversas, a cada ciclo, foi um dos
      // motivos do Egress do Supabase estourar de novo.
      messages: {
        orderBy: { createdAt: "desc" },
        take: 3,
        select: { type: true, content: true, mimeType: true, createdAt: true, direction: true },
      },
    },
    orderBy: { lastMessageAt: filter === "pendentes" ? "asc" : "desc" },
    // Finalizadas só crescem: vêm as mais recentes, e o "Carregar mais" aumenta o limite.
    ...(filter === "finalizadas" ? { take: finalizedTake(limit) } : {}),
  });

  const filteredConversations =
    filter === "pendentes" ? conversations.filter((c) => c.messages[0]?.direction === "INBOUND") : conversations;

  // Em lotes de 2000 IDs por vez — o Postgres rejeita a query acima de ~32767
  // parâmetros de bind, e sem o filtro de clínica (ex: "Todas as Clínicas") a
  // lista de conversas pode facilmente passar disso.
  const conversationIds = filteredConversations.map((c) => c.id);
  const unreadByConversation = new Map<string, number>();
  for (let i = 0; i < conversationIds.length; i += 2000) {
    const chunk = conversationIds.slice(i, i + 2000);
    const unreadCounts = await prisma.message.groupBy({
      by: ["conversationId"],
      where: {
        conversationId: { in: chunk },
        direction: "INBOUND",
        readAt: null,
      },
      _count: { id: true },
    });
    for (const u of unreadCounts) unreadByConversation.set(u.conversationId, u._count.id);
  }

  const contacts = filteredConversations.map((c) =>
    toChatContact(
      {
        ...c,
        unreadCount: unreadByConversation.get(c.id) ?? 0,
      },
      userId
    )
  );
  if (filter === "pendentes") contacts.sort((a, b) => b.sla.waitingMinutes - a.sla.waitingMinutes);
  return contacts;
}

/** Lista enxuta pro seletor de "trocar clínica da conversa" — ver updateConversationClinicAdmin. */
export async function listClinicsForReassignment() {
  await requireAdminSession();
  return prisma.clinic.findMany({
    where: { active: true },
    select: { id: true, tradeName: true },
    orderBy: { tradeName: "asc" },
  });
}

/** Mesma ideia de createContact (inbox.ts), mas o admin escolhe a clínica na hora,
 * já que ele não está vinculado a uma só. */
export async function checkContactPhoneAdmin(phone: string, clinicId: string) {
  await requireAdminSession();
  const fullPhone = formatToWhatsAppNumber(phone);
  const contact = await prisma.contact.findUnique({
    where: { phone: fullPhone },
    select: { name: true, conversations: { where: { clinicId }, select: { id: true }, take: 1 } },
  });
  if (!contact) return null;
  return { name: contact.name, conversationId: contact.conversations[0]?.id ?? null };
}

export async function createContactAdmin(name: string, phone: string, clinicId: string, extra?: NewContactExtra) {
  await requireAdminSession();

  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { id: true } });
  if (!clinic) throw new NoticeError("Clínica não encontrada");

  const trimmedName = name.trim();
  if (trimmedName.length < 2) {
    throw new NoticeError("Informe o nome do contato.");
  }
  const fullPhone = formatToWhatsAppNumber(phone);
  if (!isValidWhatsAppNumber(fullPhone)) {
    throw new NoticeError("Telefone inválido. Informe com DDD e 9 dígitos (ex: 77999998888).");
  }

  const existingContact = await prisma.contact.findUnique({
    where: { phone: fullPhone },
    select: { clinicProfiles: { where: { clinicId }, select: { cpf: true, birthDate: true, convenio: true } } },
  });
  const extraData = parseNewContactExtra(extra, existingContact?.clinicProfiles[0] ?? undefined);
  const contact = await prisma.contact.upsert({
    where: { phone: fullPhone },
    update: {},
    create: { phone: fullPhone, name: trimmedName },
  });
  await upsertProfile(prisma, contact.id, clinicId, extraData);

  let conversation = await prisma.conversation.findFirst({
    where: { contactId: contact.id, clinicId },
  });

  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: { clinicId, contactId: contact.id, status: "OPEN", lastMessageAt: new Date() },
    });
  }

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return conversation.id;
}

export type ImportContactsResult = {
  imported: number;
  skipped: { name: string; phone: string; reason: string }[];
};

/** Importação em massa (ver "Importar Contatos" em contacts-app.tsx) — só cadastra
 * o Contact (agenda de contatos), sem criar Conversation. Diferente do botão
 * "Cadastrar novo contato e iniciar conversa" (createContactAdmin), aqui o objetivo
 * é só ter o número na base pra futuros disparos/atendimento — criar uma Conversation
 * "OPEN" por linha lotava a fila de atendimento com milhares de conversas vazias
 * (sem nenhuma mensagem) numa importação grande. A Conversation nasce naturalmente
 * quando o contato manda a primeira mensagem de verdade (fluxo do webhook). Uma
 * linha com nome/telefone inválido é reportada em `skipped`, não aborta a
 * importação das demais. */
export async function importContactsAdmin(
  clinicId: string,
  rows: { name: string; phone: string; cpf?: string }[]
): Promise<ImportContactsResult> {
  await requireAdminSession();

  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { id: true } });
  if (!clinic) throw new NoticeError("Clínica não encontrada");

  const skipped: ImportContactsResult["skipped"] = [];
  let imported = 0;

  for (const row of rows) {
    const trimmedName = row.name.trim();
    if (trimmedName.length < 2) {
      skipped.push({ name: row.name, phone: row.phone, reason: "Nome inválido" });
      continue;
    }
    const fullPhone = formatToWhatsAppNumber(row.phone);
    if (!isValidWhatsAppNumber(fullPhone)) {
      skipped.push({ name: row.name, phone: row.phone, reason: "Telefone inválido" });
      continue;
    }

    const imported_ = await prisma.contact.upsert({
      where: { phone: fullPhone },
      update: {},
      create: { phone: fullPhone, name: trimmedName },
    });
    if (row.cpf?.trim()) await upsertProfile(prisma, imported_.id, clinicId, { cpf: row.cpf.trim() });
    imported++;
  }

  revalidatePath("/admin/contatos");
  return { imported, skipped };
}

/** Corrige a clínica de uma conversa que caiu na atribuição automática errada
 * (webhook do WhatsApp usa a 1ª clínica cadastrada como fallback quando não
 * acha agendamento pendente/confirmado pro telefone — ver route.ts). */
export async function updateConversationClinicAdmin(conversationId: string, clinicId: string) {
  await requireAdminSession();
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { id: true } });
  if (!clinic) throw new NoticeError("Clínica não encontrada");

  const previous = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { clinicId: true } });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { clinicId },
  });
  revalidatePath("/admin/inbox");
  // Avisa as duas clínicas — a conversa sai da fila de uma e entra na da outra.
  notifyInboxRealtime(clinicId).catch(() => {});
  if (previous && previous.clinicId !== clinicId) {
    notifyInboxRealtime(previous.clinicId).catch(() => {});
  }
}

export async function listChatAgentsAdmin() {
  await requireAdminSession();
  const users = await prisma.user.findMany({
    where: { role: { in: ["ADMIN", "CLINIC"] }, active: true, isAttendant: true },
    select: { id: true, name: true, role: true, clinic: { select: { tradeName: true } } },
    orderBy: { name: "asc" },
  });

  return users.map((u) => ({
    id: u.id,
    // Lista mistura várias clínicas — passa o nome da clínica pra não mostrar
    // "Não Atribuídas" repetido sem dizer de qual fila é cada uma.
    name: formatAgentDisplayName(u.name, u.clinic?.tradeName),
    avatar: "",
    role: u.role === "ADMIN" ? "Administrador Master" : "Atendente",
  }));
}

/** Só as `MESSAGE_PAGE_SIZE` mensagens mais recentes — ver getOlderChatMessagesAdmin
 * pro histórico mais antigo, carregado sob demanda pelo botão na tela. */
export async function getChatMessagesAdmin(conversationId: string) {
  const { userId } = await requireAdminSession();
  await recordSupportAccess(userId, conversationId);
  const latest = await prisma.message.findMany({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    take: MESSAGE_PAGE_SIZE,
    include: {
      senderUser: { select: { id: true, name: true } },
      quotedMessage: { include: { senderUser: { select: { id: true, name: true } } } },
    },
  });

  const withMediaUrls = await attachSignedUrls(latest.reverse());
  return { messages: withMediaUrls.map(toChatMessage), hasMore: latest.length === MESSAGE_PAGE_SIZE };
}

export async function getOlderChatMessagesAdmin(conversationId: string, beforeMessageId: string) {
  await requireAdminSession();

  const cursor = await prisma.message.findUnique({
    where: { id: beforeMessageId },
    select: { createdAt: true },
  });
  if (!cursor) return { messages: [], hasMore: false };

  const older = await prisma.message.findMany({
    where: { conversationId, createdAt: { lt: cursor.createdAt } },
    orderBy: { createdAt: "desc" },
    take: MESSAGE_PAGE_SIZE,
    include: {
      senderUser: { select: { id: true, name: true } },
      quotedMessage: { include: { senderUser: { select: { id: true, name: true } } } },
    },
  });

  const withMediaUrls = await attachSignedUrls(older.reverse());
  return { messages: withMediaUrls.map(toChatMessage), hasMore: older.length === MESSAGE_PAGE_SIZE };
}

export async function getChatContactHistoryAdmin(conversationId: string) {
  const { userId } = await requireAdminSession();
  await recordSupportAccess(userId, conversationId);
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { contact: { select: { phone: true } } },
  });
  if (!conversation || !conversation.contact.phone) return [];

  const appointments = await prisma.appointment.findMany({
    where: { patientPhone: conversation.contact.phone },
    include: { clinicProcedure: { include: { clinic: true, procedure: true } } },
    orderBy: { date: "desc" },
    take: 5,
  });

  // CONFIRMED e NO_SHOW ganham status próprios (não colapsam mais em "agendada"/"cancelada")
  // — mesma mudança de getChatContactHistory em inbox.ts, ver patient-record-sheet.tsx.
  const statusMap = { PENDING: "agendada", CONFIRMED: "confirmada", COMPLETED: "concluida", CANCELLED: "cancelada", NO_SHOW: "no_show" } as const;
  const todayUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

  return appointments.map((a) => {
    const effectivePrice = a.clinicProcedure.promotionalPrice ?? a.clinicProcedure.price;
    return {
      id: a.id,
      specialty: a.clinicProcedure.procedure.name,
      doctor: a.clinicProcedure.clinic.tradeName,
      date: new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" }).format(a.date),
      status: statusMap[a.status],
      price: Number(effectivePrice) > 0 ? formatCurrency(effectivePrice.toString()) : undefined,
      preparationInstructions: a.clinicProcedure.procedure.preparationInstructions ?? undefined,
      isUpcoming: a.date.getTime() >= todayUtc.getTime() && (a.status === "PENDING" || a.status === "CONFIRMED"),
    };
  });
}

/** Mesma ideia de listContactMedia em inbox.ts — ver lá pro porquê. */
export async function listContactMediaAdmin(conversationId: string) {
  const { userId } = await requireAdminSession();
  await recordSupportAccess(userId, conversationId);
  const messages = await prisma.message.findMany({
    where: { conversationId, type: { in: ["ATTACHMENT", "AUDIO"] }, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, mimeType: true, mediaPath: true, attachmentName: true, attachmentSize: true, createdAt: true },
  });
  const withUrls = await attachSignedUrls(messages);
  return withUrls.map((m) => ({
    id: m.id,
    mimeType: m.mimeType,
    url: m.mediaUrl,
    attachmentName: m.attachmentName,
    attachmentSize: m.attachmentSize,
    createdAt: new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(m.createdAt),
  }));
}

/** Mesma lógica de resolveQuotedRef em inbox.ts (ver ali o porquê) — duplicada aqui
 * seguindo o padrão dual clínica/admin já usado no resto do arquivo. */
async function resolveQuotedRefAdmin(
  conversationId: string,
  contactPhone: string,
  replyToMessageId: string | undefined
): Promise<QuotedMessageRef | undefined> {
  if (!replyToMessageId) return undefined;
  const quoted = await prisma.message.findUnique({ where: { id: replyToMessageId } });
  if (!quoted || quoted.conversationId !== conversationId || !quoted.whatsappKeyId) return undefined;
  return {
    keyId: quoted.whatsappKeyId,
    remoteJid: `${formatToWhatsAppNumber(contactPhone)}@s.whatsapp.net`,
    fromMe: quoted.direction === "OUTBOUND",
  };
}

export async function sendMessageAdmin(
  conversationId: string,
  content: string,
  isInternalNote?: boolean,
  replyToMessageId?: string
) {
  const { userId } = await requireAdminSession();
  const data = sendMessageSchema.parse({ conversationId, content, isInternalNote });

  const conversation = await prisma.conversation.findUnique({
    where: { id: data.conversationId },
    include: { contact: CONTACT_WITH_PROFILES },
  });

  if (!conversation) {
    throw new NoticeError("Conversa não encontrada");
  }

  if (isInternalNote) {
    const note = await prisma.message.create({
      data: {
        conversationId: data.conversationId,
        direction: "OUTBOUND",
        content: data.content,
        status: "SENT",
        type: "INTERNAL_NOTE",
        senderUserId: userId,
      },
    });
    await prisma.conversation.update({
      where: { id: data.conversationId },
      data: { lastMessageAt: new Date() },
    });
    revalidatePath("/admin/inbox");
    notifyInboxRealtime(conversation.clinicId).catch(() => {});
    return note;
  }

  await assertCanSendText(conversation);
  const quotedRef =
    conversation.channel === "INSTAGRAM" || !conversation.contact.phone
      ? undefined
      : await resolveQuotedRefAdmin(data.conversationId, conversation.contact.phone, replyToMessageId);

  const message = await prisma.message.create({
    data: {
      conversationId: data.conversationId,
      direction: "OUTBOUND",
      content: data.content,
      status: "SENT",
      senderUserId: userId,
      quotedMessageId: quotedRef ? replyToMessageId : null,
    },
  });

  await prisma.conversation.update({
    where: { id: data.conversationId },
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false },
  });

  // Precisa esperar o envio de verdade (não fire-and-forget) — ver comentário na
  // versão clínica (sendMessage, inbox.ts): numa função serverless o processo pode
  // ser encerrado antes do ".then()" salvar o whatsappKeyId, e sem ele a mensagem
  // nunca fica editável nem casa os acks de entrega/leitura.
  try {
    const result = await dispatchOutboundText(conversation, data.content, "chat.outbound_admin", quotedRef);
    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
    } else if (result.keyId) {
      await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
    }
  } catch {
    await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
  }

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return message;
}

/** Atendente (admin) anexa uma imagem ou PDF pra enviar ao paciente pelo WhatsApp. */
export async function sendMediaMessageAdmin(conversationId: string, formData: FormData) {
  const { userId } = await requireAdminSession();

  const file = formData.get("file");
  if (!(file instanceof File)) throw new NoticeError("Nenhum arquivo enviado");
  if (!ALLOWED_MEDIA_MIME_TYPES.includes(file.type)) {
    throw new NoticeError("Tipo de arquivo não suportado. Envie uma imagem ou um PDF.");
  }
  if (file.size > MAX_MEDIA_SIZE_BYTES) {
    throw new NoticeError("Arquivo muito grande. O limite é 15 MB.");
  }
  // Legenda da foto (editor do Chat). Só imagem/documento — o WhatsApp limita a 1024 caracteres.
  const rawCaption = formData.get("caption");
  const caption = typeof rawCaption === "string" ? rawCaption.trim().slice(0, 1024) : "";

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { contact: CONTACT_WITH_PROFILES },
  });
  if (!conversation) {
    throw new NoticeError("Conversa não encontrada");
  }
  const waPhone = requireWhatsAppPhone(conversation);

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploaded = await uploadWhatsAppMedia(conversationId, buffer, file.type, { strict: true });
  if (!uploaded) {
    throw new NoticeError("Não foi possível processar o arquivo. Tente novamente.");
  }

  const message = await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      content: caption,
      status: "SENT",
      type: "ATTACHMENT",
      mediaPath: uploaded.path,
      mimeType: file.type,
      attachmentName: file.name,
      attachmentSize: formatFileSize(uploaded.sizeBytes),
      senderUserId: userId,
    },
  });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false },
  });

  const signedUrl = await getSignedMediaUrl(uploaded.path);
  if (signedUrl) {
    // Await por robustez, não fire-and-forget — ver comentário em sendMessageAdmin.
    try {
      const result = await sendWhatsAppMedia(waPhone, signedUrl, file.type, file.name, caption, "chat.outbound_admin.media", conversation.clinicId);
      if (!result.success && !result.skipped) {
        await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
      } else if (result.keyId) {
        await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
      }
    } catch {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
    }
  }

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return message;
}

/** Mirror admin de sendAudioMessage (inbox.ts) — sem checagem de clínica, igual aos outros mirrors. */
export async function sendAudioMessageAdmin(conversationId: string, formData: FormData) {
  const { userId } = await requireAdminSession();

  const file = formData.get("file");
  if (!(file instanceof File)) throw new NoticeError("Nenhum áudio enviado");
  if (!file.type.startsWith("audio/")) {
    throw new NoticeError("Arquivo inválido. Envie um áudio.");
  }
  if (file.size > MAX_MEDIA_SIZE_BYTES) {
    throw new NoticeError("Áudio muito grande. O limite é 15 MB.");
  }
  const durationSeconds = Number(formData.get("duration")) || 0;

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { contact: CONTACT_WITH_PROFILES },
  });
  if (!conversation) {
    throw new NoticeError("Conversa não encontrada");
  }
  const waPhone = requireWhatsAppPhone(conversation);

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploaded = await uploadWhatsAppMedia(conversationId, buffer, file.type, { strict: true });
  if (!uploaded) {
    throw new NoticeError("Não foi possível processar o áudio. Tente novamente.");
  }

  const message = await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      content: "",
      status: "SENT",
      type: "AUDIO",
      mediaPath: uploaded.path,
      mimeType: file.type,
      audioDuration: formatDuration(durationSeconds),
      senderUserId: userId,
    },
  });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false },
  });

  const signedUrl = await getSignedMediaUrl(uploaded.path);
  if (signedUrl) {
    try {
      const result = await sendWhatsAppAudio(waPhone, signedUrl, "chat.outbound_admin.audio", conversation.clinicId);
      if (!result.success && !result.skipped) {
        await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
      } else if (result.keyId) {
        await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
      }
    } catch {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
    }
  }

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return message;
}

/** Mirror admin de shareContact (inbox.ts) — sem checagem de clínica. */
export async function shareContactAdmin(conversationId: string, target?: { name: string; phone: string }) {
  const { userId } = await requireAdminSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { contact: CONTACT_WITH_PROFILES, clinic: true },
  });
  if (!conversation) {
    throw new NoticeError("Conversa não encontrada");
  }
  const waPhone = requireWhatsAppPhone(conversation);

  const contactName = target?.name ?? conversation.clinic.tradeName;
  const contactPhone = target?.phone ?? (conversation.clinic.phone ?? conversation.clinic.whatsapp);
  if (!contactPhone) {
    throw new NoticeError(target ? "Contato sem telefone cadastrado." : "Clínica sem telefone cadastrado.");
  }

  const message = await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      content: `${contactName} — ${contactPhone}`,
      status: "SENT",
      type: "CONTACT",
      senderUserId: userId,
    },
  });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false },
  });

  try {
    const result = await sendWhatsAppContact(
      waPhone,
      contactName,
      contactPhone,
      "chat.outbound_admin.contact",
      conversation.clinicId
    );
    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
    } else if (result.keyId) {
      await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
    }
  } catch {
    await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
  }

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return message;
}

/** Mirror admin de toggleReaction (inbox.ts) — sem checagem de clínica. */
export async function toggleReactionAdmin(messageId: string, emoji: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message) {
    throw new NoticeError("Mensagem não encontrada");
  }
  const waPhone = requireWhatsAppPhone(message.conversation);
  if (!message.whatsappKeyId) {
    throw new NoticeError("Essa mensagem nunca chegou a sincronizar com o WhatsApp.");
  }

  const isRemoving = message.agentReaction === emoji;
  const target: QuotedMessageRef = {
    keyId: message.whatsappKeyId,
    remoteJid: `${formatToWhatsAppNumber(waPhone)}@s.whatsapp.net`,
    fromMe: message.direction === "OUTBOUND",
  };

  const result = await sendWhatsAppReaction(target, isRemoving ? "" : emoji, "chat.outbound_admin.reaction", message.conversation.clinicId);
  if (!result.success && !result.skipped) {
    throw new NoticeError("Não foi possível enviar a reação.");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { agentReaction: isRemoving ? null : emoji },
  });

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(message.conversation.clinicId).catch(() => {});
  return updated;
}

/** Mirror admin de toggleStarred (inbox.ts) — sem checagem de clínica. */
export async function toggleStarredAdmin(messageId: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message) {
    throw new NoticeError("Mensagem não encontrada");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { starredAt: message.starredAt ? null : new Date() },
  });

  revalidatePath("/admin/inbox");
  return updated;
}

/** Mirror admin de forwardMessage (inbox.ts) — restrição "mesma clínica" vem da
 * clínica de origem/destino comparadas entre si (sem clínica própria na sessão). */
export async function forwardMessageAdmin(messageId: string, targetConversationId: string) {
  await requireAdminSession();

  const source = await prisma.message.findUnique({ where: { id: messageId } });
  if (!source) {
    throw new NoticeError("Mensagem não encontrada");
  }
  const [sourceConv, targetConv] = await Promise.all([
    prisma.conversation.findUnique({ where: { id: source.conversationId }, select: { clinicId: true } }),
    prisma.conversation.findUnique({ where: { id: targetConversationId }, select: { clinicId: true } }),
  ]);
  if (!sourceConv || !targetConv || sourceConv.clinicId !== targetConv.clinicId) {
    throw new NoticeError("Só é possível encaminhar entre conversas da mesma clínica.");
  }

  if (source.type === "INTERNAL_NOTE") {
    throw new NoticeError("Nota interna não pode ser encaminhada.");
  }

  if (source.type === "TEXT") {
    return sendMessageAdmin(targetConversationId, source.content);
  }

  if (source.type === "CONTACT") {
    const [name, phone] = source.content.split(" — ");
    return shareContactAdmin(targetConversationId, { name, phone });
  }

  if (!source.mediaPath || !source.mimeType) {
    throw new NoticeError("Arquivo original não encontrado para encaminhar.");
  }
  const buffer = await downloadWhatsAppMedia(source.mediaPath);
  if (!buffer) {
    throw new NoticeError("Não foi possível baixar o arquivo original.");
  }
  const fileName = source.attachmentName || `arquivo.${source.mimeType.split("/")[1] || "bin"}`;
  const file = new File([new Uint8Array(buffer)], fileName, { type: source.mimeType });
  const formData = new FormData();
  formData.append("file", file);

  if (source.type === "AUDIO") {
    const [minutes, seconds] = (source.audioDuration || "0:00").split(":").map(Number);
    formData.append("duration", String((minutes || 0) * 60 + (seconds || 0)));
    return sendAudioMessageAdmin(targetConversationId, formData);
  }
  return sendMediaMessageAdmin(targetConversationId, formData);
}

/** Reenvia uma mensagem OUTBOUND que falhou (texto, anexo ou áudio) — ver resendMessage (inbox.ts). */
export async function resendMessageAdmin(messageId: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message) return { success: false as const, error: "Mensagem não encontrada" };
  if (message.direction !== "OUTBOUND" || message.type === "INTERNAL_NOTE") {
    return { success: false as const, error: "Essa mensagem não pode ser reenviada." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { status: "SENT" } });
  const clinicId = message.conversation.clinicId;

  if (message.type === "ATTACHMENT" || message.type === "AUDIO") {
    if (!message.mediaPath) {
      return { success: false as const, error: "Arquivo original não encontrado para reenviar." };
    }
    const phone = message.conversation.channel === "INSTAGRAM" ? null : message.conversation.contact.phone;
    if (!phone) {
      await prisma.message.update({ where: { id: messageId }, data: { status: "FAILED" } });
      return { success: false as const, error: "Reenvio de arquivo não disponível para este contato." };
    }
    const signedUrl = await getSignedMediaUrl(message.mediaPath);
    if (!signedUrl) {
      return { success: false as const, error: "Não foi possível gerar o link do arquivo." };
    }

    const result =
      message.type === "AUDIO"
        ? await sendWhatsAppAudio(phone, signedUrl, "chat.retry.audio", clinicId)
        : await sendWhatsAppMedia(
            phone,
            signedUrl,
            message.mimeType || "application/octet-stream",
            message.attachmentName || "arquivo",
            "",
            "chat.retry.media",
            clinicId
          );

    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: messageId }, data: { status: "FAILED" } });
      return { success: false as const, error: "Falha ao reenviar. Verifique se o número do contato está correto." };
    }
    if (result.keyId) {
      await prisma.message.update({ where: { id: messageId }, data: { whatsappKeyId: result.keyId } });
    }
  } else {
    const result = await dispatchOutboundText(message.conversation, message.content, "chat.retry_admin");
    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: messageId }, data: { status: "FAILED" } });
      return { success: false as const, error: "Falha ao reenviar. Verifique se o número do contato está correto." };
    }
    if (result.keyId) {
      await prisma.message.update({ where: { id: messageId }, data: { whatsappKeyId: result.keyId } });
    }
  }

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true as const };
}

/** Ver editMessage (actions/inbox.ts) — mesma regra, sem exigir uma clínica
 * dona da sessão (o admin enxerga conversas de todas). */
export async function editMessageAdmin(messageId: string, newText: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message) {
    return { success: false as const, error: "Mensagem não encontrada." };
  }

  const check = canEditMessage(message);
  if (!check.ok) {
    return { success: false as const, error: check.reason };
  }

  const trimmed = newText.trim();
  if (!trimmed) {
    return { success: false as const, error: "A mensagem não pode ficar vazia." };
  }
  if (trimmed === message.content) {
    return { success: true as const };
  }

  if (message.conversation.channel === "INSTAGRAM" || !message.conversation.contact.phone) {
    return { success: false as const, error: "Edição não disponível para este contato." };
  }
  const result = await editWhatsAppMessage(
    message.conversation.contact.phone,
    message.whatsappKeyId!,
    trimmed,
    "chat.edit_admin",
    message.conversation.clinicId
  );
  if (!result.success && !result.skipped) {
    return { success: false as const, error: "Não foi possível editar no WhatsApp. Tente novamente." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { content: trimmed, editedAt: new Date() } });
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(message.conversation.clinicId).catch(() => {});
  return { success: true as const };
}


/** Ver deleteMessage (actions/inbox.ts) — sem exigir a clínica da sessão. */
export async function deleteMessageAdmin(messageId: string) {
  await requireAdminSession();
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message) return { success: false as const, error: "Mensagem não encontrada." };
  const check = canDeleteMessage(message);
  if (!check.ok) return { success: false as const, error: check.reason };
  if (message.conversation.channel === "INSTAGRAM" || !message.conversation.contact.phone) {
    return { success: false as const, error: "Apagar não está disponível para este contato." };
  }
  const result = await deleteWhatsAppMessageForEveryone(message.conversation.contact.phone, message.whatsappKeyId!, "chat.delete_admin", message.conversation.clinicId);
  if (!result.success && !result.skipped) {
    return { success: false as const, error: "Não foi possível apagar no WhatsApp. Tente novamente." };
  }
  await prisma.message.update({ where: { id: messageId }, data: { deletedAt: new Date() } });
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(message.conversation.clinicId).catch(() => {});
  return { success: true as const };
}

/** Espelho de transcribeMessageAudio (src/actions/inbox.ts) pro escopo admin. */
export async function transcribeMessageAudioAdmin(messageId: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message) {
    return { success: false as const, error: "Mensagem não encontrada." };
  }
  if (message.type !== "AUDIO" || !message.mediaPath) {
    return { success: false as const, error: "Esta mensagem não tem áudio pra transcrever." };
  }
  if (message.transcription) {
    return { success: true as const, transcription: message.transcription };
  }

  const buffer = await downloadWhatsAppMedia(message.mediaPath);
  if (!buffer) {
    return { success: false as const, error: "Não consegui baixar o áudio pra transcrever." };
  }

  const transcription = await transcribeAudio(buffer, message.mimeType || "audio/ogg");
  if (!transcription) {
    return { success: false as const, error: "Não foi possível transcrever esse áudio. Tente de novo." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { transcription } });
  return { success: true as const, transcription };
}

/** Espelho de extractMessageInvoiceData (src/actions/inbox.ts) pro escopo admin. */
export async function extractMessageInvoiceDataAdmin(messageId: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message) {
    return { success: false as const, error: "Mensagem não encontrada." };
  }
  if (!mentionsInvoiceRequest(message.content)) {
    return { success: false as const, error: "Esta mensagem não parece ser um pedido de nota fiscal." };
  }
  if (message.extractedInvoiceData) {
    return { success: true as const, data: message.extractedInvoiceData as InvoiceData };
  }

  const data = await extractInvoiceData(message.content, await privacyForConversation(message.conversationId));
  if (!data) {
    return { success: false as const, error: "Não foi possível extrair dados dessa mensagem. Tente de novo." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { extractedInvoiceData: data } });
  return { success: true as const, data };
}

/** Espelho de processMessageDocument (src/actions/inbox.ts) pro escopo admin — sem
 * clinicId de sessão (admin vê todas), usa o clinicId da própria conversa. */
export async function processMessageDocumentAdmin(messageId: string) {
  await requireAdminSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { select: { clinicId: true, contact: { select: { name: true } } } } },
  });
  if (!message) {
    return { success: false as const, error: "Mensagem não encontrada." };
  }
  if (message.type !== "ATTACHMENT" || !message.mediaPath || !message.mimeType?.startsWith("image/")) {
    return { success: false as const, error: "Esta mensagem não tem uma imagem de documento pra analisar." };
  }

  const cached = (message.extractedDocumentData as DocumentReviewData | null)?.extracted ?? null;
  let extracted = cached;
  let rawOcrTextLength = cached ? cached.proceduresFound.join(" ").length : 0;

  if (!extracted) {
    const buffer = await downloadWhatsAppMedia(message.mediaPath);
    if (!buffer) {
      return { success: false as const, error: "Não foi possível baixar a imagem pra analisar." };
    }
    const processed = await processDocumentMessage({
      buffer,
      mimeType: message.mimeType,
      knownPatientNames: [message.conversation.contact.name],
    });
    if (!processed) {
      return { success: false as const, error: "Não foi possível ler o documento. Tente de novo." };
    }
    extracted = processed.extracted;
    rawOcrTextLength = processed.rawOcrText.length;
  }

  const validation = await validateExtractedDocument(message.conversation.clinicId, extracted, rawOcrTextLength);
  const data: DocumentReviewData = { extracted, validation };

  await prisma.message.update({ where: { id: messageId }, data: { extractedDocumentData: data } });
  return { success: true as const, data };
}

/** Espelho de getReplySuggestions (src/actions/inbox.ts) pro escopo admin. */
export async function getReplySuggestionsAdmin(conversationId: string, quotedMessageContent?: string): Promise<string[]> {
  await requireAdminSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, clinic: { select: { tradeName: true, name: true } } },
  });
  if (!conversation) return [];

  return generateReplySuggestions(
    conversationId,
    conversation.clinicId,
    conversation.clinic.tradeName || conversation.clinic.name,
    quotedMessageContent
  );
}

/** Abre um chamado no GLPI (help desk interno da TIVDC) a partir da última
 * mensagem do paciente nessa conversa — decisão manual do atendente (botão
 * "Abrir Chamado no GLPI" no menu da conversa), nunca automático. Ver
 * src/lib/glpi.ts pro cliente da API em si; aqui só monta nome/conteúdo do
 * chamado e registra o resultado como nota interna na conversa. */
export async function openGlpiTicketAdmin(conversationId: string) {
  await requireAdminSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      contact: CONTACT_WITH_PROFILES,
      messages: {
        where: { type: { not: "INTERNAL_NOTE" }, direction: "INBOUND", deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { content: true },
      },
    },
  });
  if (!conversation) {
    return { success: false as const, error: "Conversa não encontrada." };
  }

  const lastInbound = conversation.messages[0]?.content?.trim();
  if (!lastInbound) {
    return { success: false as const, error: "Não há mensagem do paciente nessa conversa pra virar chamado." };
  }

  const firstLine = lastInbound.split("\n")[0].trim();
  const name = firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine || "Solicitação via WhatsApp";
  const content = `Chamado aberto a partir de uma conversa do WhatsApp.\nContato: ${conversation.contact.name} (${conversation.contact.phone ? formatPhone(conversation.contact.phone) : "sem telefone"})\n\nMensagem do paciente:\n${lastInbound}`;

  const result = await createGlpiTicket(name, content, conversation.contact.glpiEntityId ?? undefined);

  if (result.success) {
    const ticketUrl = buildGlpiTicketUrl(result.ticketId);
    await prisma.message.create({
      data: {
        conversationId,
        direction: "OUTBOUND",
        type: "INTERNAL_NOTE",
        content: `🎫 Chamado #${result.ticketId} aberto no GLPI.${ticketUrl ? ` ${ticketUrl}` : ""}`,
        status: "SENT",
      },
    });
    revalidatePath("/admin/inbox");
    notifyInboxRealtime(conversation.clinicId).catch(() => {});
  }

  return result;
}

/** Lista as empresas (entidades) cadastradas no GLPI, pro admin vincular um contato
 * (ver updateContactGlpiEntity) — usado só na conversa do TIVDC. */
export async function listGlpiEntitiesAdmin() {
  await requireAdminSession();
  return listGlpiEntities();
}

/** Vincula (ou desvincula, com `glpiEntityId: null`) o contato dessa conversa a uma
 * empresa do GLPI — todo chamado aberto depois disso (manual ou pela IA) já cai na
 * entidade certa. `conversationId` (não o id do Contact) pelo mesmo motivo de
 * updateContactInfoAdmin: é o que a tela tem em mãos (ver Contact.id em chat-crm.ts). */
export async function updateContactGlpiEntity(conversationId: string, glpiEntityId: number | null) {
  await requireAdminSession();
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { contactId: true } });
  if (!conversation) return { success: false as const, error: "Conversa não encontrada." };
  await prisma.contact.update({ where: { id: conversation.contactId }, data: { glpiEntityId } });
  revalidatePath("/admin/inbox");
  return { success: true as const };
}

/** Carga do atendente (conversas esperando resposta dele) — só aviso, ver attendant-load.ts. */
export async function getAttendantCapacityAdmin() {
  const { userId } = await requireAdminSession();
  return getAttendantLoad(userId);
}

/** Idem — sem clinicId porque o admin enxerga conversas de todas as clínicas. */
export async function getUnassignedCountAdmin() {
  await requireAdminSession();
  return prisma.conversation.count({ where: { assignedUserId: null, status: { in: ACTIVE_STATUSES }, archivedAt: null } });
}

export async function getOldestUnassignedWaitMinutesAdmin() {
  await requireAdminSession();
  const oldest = await prisma.conversation.findFirst({
    where: { assignedUserId: null, status: { in: ACTIVE_STATUSES } },
    orderBy: { lastMessageAt: "asc" },
    select: { lastMessageAt: true },
  });
  if (!oldest?.lastMessageAt) return null;
  return Math.floor((Date.now() - oldest.lastMessageAt.getTime()) / 60000);
}

/** Mesma ideia de getPendingCount (inbox.ts) — ver comentário lá pro porquê do SQL
 * cru. Sem filtro de clínica aqui: conta em todas (o seletor de clínica do admin filtra
 * a LISTA, não esse contador ambiente). */
export async function getPendingCountAdmin() {
  await requireAdminSession();
  const result = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM (
      SELECT DISTINCT ON (m.conversation_id) m.direction
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      WHERE c.status IN ('OPEN', 'PENDING')
        AND c.archived_at IS NULL
      ORDER BY m.conversation_id, m.created_at DESC
    ) last_messages
    WHERE direction = 'INBOUND'
  `;
  return Number(result[0]?.count ?? 0);
}

/** Atribuição só para atendente da clínica da conversa (ou admin) — uma clínica nunca
 * aparece como dona de conversa de outra. */
async function assertAssigneeBelongsToConversationClinic(conversationId: string, targetUserId: string) {
  const [conversation, target] = await Promise.all([
    prisma.conversation.findUnique({ where: { id: conversationId }, select: { clinicId: true } }),
    prisma.user.findUnique({ where: { id: targetUserId }, select: { role: true, clinicId: true } }),
  ]);
  if (!conversation) throw new NoticeError("Conversa não encontrada");
  if (!canAssignTo(target, conversation.clinicId)) {
    throw new NoticeError("Esse atendente é de outra clínica. Escolha alguém da clínica da conversa.");
  }
}

export async function assignConversationToUserAdmin(conversationId: string, targetUserId: string | null) {
  const { userId } = await requireAdminSession();
  if (targetUserId) await assertAssigneeBelongsToConversationClinic(conversationId, targetUserId);
  const updated = await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      assignedUserId: targetUserId,
      assignedAt: targetUserId ? new Date() : null,
      status: "OPEN",
      assignmentSeenAt: targetUserId ? assignmentSeenAtFor(targetUserId, userId) : null,
    },
    select: { clinicId: true },
  });
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(updated.clinicId).catch(() => {});
  return { success: true };
}

export async function claimConversationAdmin(conversationId: string) {
  const { userId } = await requireAdminSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { assignedUser: { select: { id: true, name: true } } },
  });

  if (!conversation) {
    return { success: false, message: "Conversa não encontrada." };
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { assignedUserId: userId, assignedAt: new Date(), status: "OPEN", assignmentSeenAt: assignmentSeenAtFor(userId, userId) },
  });

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return { success: true };
}

/** "Devolver pra IA" (admin) — ver reactivateAiForConversation em actions/inbox.ts pra
 * detalhe da decisão de não pular o consentimento LGPD. */
export async function reactivateAiForConversationAdmin(conversationId: string) {
  await requireAdminSession();

  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation) {
    return { success: false, message: "Conversa não encontrada." };
  }

  const aiConfig = await getAiAttendantConfig(conversation.clinicId);
  if (!aiConfig) {
    return { success: false, message: "Esta clínica não tem atendente de IA ativo." };
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { aiEnabled: true },
  });

  await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      type: "INTERNAL_NOTE",
      content: "🤖 Atendimento devolvido pra IA.",
      status: "SENT",
    },
  });

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(conversation.clinicId).catch(() => {});
  return { success: true };
}

export async function transferConversationAdmin(conversationId: string, targetUserId: string) {
  const { userId } = await requireAdminSession();
  await assertAssigneeBelongsToConversationClinic(conversationId, targetUserId);

  // Mesma regra do lado clínica (ver transferConversation em actions/inbox.ts): a conta
  // genérica "Equipe {nome da clínica}" representa a fila geral, não um atendente de verdade.
  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { name: true, clinic: { select: { tradeName: true } } },
  });
  const isTeamQueue = targetUser ? isTeamQueueUser(targetUser) : false;

  const updated = await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      assignedUserId: isTeamQueue ? null : targetUserId,
      assignedAt: isTeamQueue ? null : new Date(),
      status: "OPEN",
      assignmentSeenAt: isTeamQueue ? null : assignmentSeenAtFor(targetUserId, userId),
    },
    select: { clinicId: true },
  });

  revalidatePath("/admin/inbox");
  notifyInboxRealtime(updated.clinicId).catch(() => {});
  return { success: true };
}

/** Contadores da fila do Chat (admin) numa chamada só — ver getInboxStats em inbox.ts. */
export async function getInboxStatsAdmin() {
  await requireAdminSession();
  const [capacity, unassignedWaitMinutes, unassignedCount, pendingCount, unseenAssignments] = await Promise.all([
    getAttendantCapacityAdmin(),
    getOldestUnassignedWaitMinutesAdmin(),
    getUnassignedCountAdmin(),
    getPendingCountAdmin(),
    getUnseenAssignmentNotificationsAdmin(),
  ]);
  return { capacity, unassignedWaitMinutes, unassignedCount, pendingCount, unseenAssignments };
}

/** Conversas atribuídas a mim (transferência de outro atendente, ou atribuição
 * manual feita por outro admin) que eu ainda não abri — ver a versão pro lado
 * clínica em getUnseenAssignmentNotifications (actions/inbox.ts). */
export async function getUnseenAssignmentNotificationsAdmin() {
  const { userId } = await requireAdminSession();
  const conversations = await prisma.conversation.findMany({
    where: { assignedUserId: userId, assignmentSeenAt: null, status: { in: ACTIVE_STATUSES } },
    select: { id: true, contact: { select: { name: true } } },
  });
  return conversations.map((c) => ({ conversationId: c.id, contactName: c.contact.name }));
}

/** Chamado ao abrir a conversa — ver markAssignmentSeen (actions/inbox.ts). */
export async function markAssignmentSeenAdmin(conversationId: string) {
  const { userId } = await requireAdminSession();
  await prisma.conversation.updateMany({
    where: { id: conversationId, assignedUserId: userId, assignmentSeenAt: null },
    data: { assignmentSeenAt: new Date() },
  });
}

/** Meia-noite de hoje no fuso da Bahia (UTC-3, sem horário de verão) — igual ao já
 * usado em bridge-reminders.ts, mas aqui precisa virar um instante real (não só os
 * campos de calendário) pra servir de filtro numa query `createdAt >= since`. */
function startOfTodayInBahia(): Date {
  const BAHIA_OFFSET_MS = 3 * 60 * 60 * 1000;
  const shifted = new Date(Date.now() - BAHIA_OFFSET_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() + BAHIA_OFFSET_MS);
}

/** Quantas respostas foram mandadas hoje direto pelo celular conectado (fora do
 * painel) — ver o log criado em "outbound_from_device" no webhook do WhatsApp.
 * Sem `clinicId`, soma todas as clínicas e devolve o detalhamento por clínica
 * (visão "Todas as Clínicas" do admin); as que não deram pra identificar a
 * clínica (instância compartilhada, sem vínculo direto) entram em `unidentified`. */
export async function getOutboundFromDeviceStatsAdmin(clinicId?: string) {
  await requireAdminSession();
  const since = startOfTodayInBahia();

  const logs = await prisma.webhookLog.findMany({
    where: { event: "whatsapp.inbound", status: { in: ["IGNORED", "SUCCESS"] }, createdAt: { gte: since } },
    select: { payload: true },
  });

  const relevant = logs
    .map((l) => l.payload as Record<string, unknown> | null)
    .filter((p): p is Record<string, unknown> => Boolean(p) && p?.kind === "outbound_from_device");

  const filtered = clinicId ? relevant.filter((p) => p.clinicId === clinicId) : relevant;

  if (clinicId) {
    return { total: filtered.length, byClinic: [], unidentified: 0 };
  }

  const countByClinicId = new Map<string, number>();
  let unidentified = 0;
  for (const p of filtered) {
    if (typeof p.clinicId === "string") {
      countByClinicId.set(p.clinicId, (countByClinicId.get(p.clinicId) ?? 0) + 1);
    } else {
      unidentified++;
    }
  }

  const clinicIds = Array.from(countByClinicId.keys());
  const clinics = clinicIds.length
    ? await prisma.clinic.findMany({ where: { id: { in: clinicIds } }, select: { id: true, tradeName: true } })
    : [];
  const nameById = new Map(clinics.map((c) => [c.id, c.tradeName]));

  return {
    total: filtered.length,
    byClinic: Array.from(countByClinicId.entries()).map(([id, count]) => ({
      clinicId: id,
      clinicName: nameById.get(id) ?? "Clínica desconhecida",
      count,
    })),
    unidentified,
  };
}

export async function updateConversationTagsAdmin(conversationId: string, tags: string[]) {
  await requireAdminSession();
  const data = updateTagsSchema.parse({ conversationId, tags });
  await prisma.conversation.update({
    where: { id: data.conversationId },
    data: { tags: data.tags },
  });
  revalidatePath("/admin/inbox");
}

export async function updateContactInfoAdmin(
  conversationId: string,
  data: {
    name: string;
    cpf?: string;
    phone?: string;
    convenio?: string;
    preferredDoctor?: string;
    rg?: string;
    birthDate?: string;
    address?: string;
    insuranceCardNumber?: string;
    notes?: string;
  }
) {
  const { userId: adminUserId } = await requireAdminSession();

  const trimmedName = data.name.trim();
  if (trimmedName.length < 2) {
    return { success: false as const, error: "Informe o nome do paciente." };
  }

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { contactId: true, clinicId: true },
  });
  if (!conversation) {
    return { success: false as const, error: "Conversa não encontrada" };
  }
  await recordSupportAccess(adminUserId, conversationId, "SUPORTE_EDITOU_CADASTRO");

  let fullPhone: string | undefined;
  if (data.phone !== undefined) {
    fullPhone = formatToWhatsAppNumber(data.phone);
    if (!isValidWhatsAppNumber(fullPhone)) {
      return { success: false as const, error: "Telefone inválido. Informe com DDD e 9 dígitos (ex: 77999998888)." };
    }
  }

  try {
    await prisma.contact.update({
      where: { id: conversation.contactId },
      data: { name: trimmedName, ...(fullPhone ? { phone: fullPhone } : {}) },
    });
    // Dados cadastrais no perfil da clínica DESTA conversa.
    const opt = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
    await upsertProfile(prisma, conversation.contactId, conversation.clinicId, {
      cpf: data.cpf === undefined ? null : data.cpf.trim() || null,
      convenio: opt(data.convenio),
      preferredDoctor: opt(data.preferredDoctor),
      rg: opt(data.rg),
      birthDate: data.birthDate === undefined ? undefined : data.birthDate ? new Date(`${data.birthDate}T00:00:00.000Z`) : null,
      address: opt(data.address),
      insuranceCardNumber: opt(data.insuranceCardNumber),
      notes: opt(data.notes),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false as const, error: "Esse telefone já está cadastrado em outro contato." };
    }
    throw error;
  }
  revalidatePath("/admin/inbox");
  return { success: true as const };
}

export async function refreshContactPhotoAdmin(conversationId: string) {
  await requireAdminSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, contact: { select: { id: true, phone: true, photoUrl: true, photoUpdatedAt: true } } },
  });
  if (!conversation) {
    throw new NoticeError("Conversa não encontrada");
  }
  const { contact } = conversation;
  // Contato de Instagram não tem telefone — a foto vem do perfil do Instagram
  // (gravada pelo webhook), não do WhatsApp.
  if (!contact.phone) return contact.photoUrl;
  const cacheAgeMs = contact.photoUpdatedAt ? Date.now() - contact.photoUpdatedAt.getTime() : Infinity;
  if (cacheAgeMs < CONTACT_PHOTO_CACHE_DAYS * 24 * 60 * 60 * 1000) {
    return contact.photoUrl;
  }

  const photoUrl = await fetchWhatsAppProfilePicture(contact.phone, conversation.clinicId);
  await prisma.contact.update({
    where: { id: contact.id },
    data: { photoUrl, photoUpdatedAt: new Date() },
  });
  return photoUrl;
}

export async function updateConversationFunnelStageAdmin(conversationId: string, stage: FunnelStage) {
  const { userId } = await requireAdminSession();

  // Tag automática ao entrar em Orçamento/Agendado — ver updateConversationFunnelStage (inbox.ts).
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { tags: true, funnelStage: true } });
  const funnelTag = stage === "orcamento" ? BUDGET_SENT_TAG : stage === "agendado" ? SCHEDULED_TAG : null;
  const shouldTag = funnelTag && conversation && !conversation.tags.includes(funnelTag);

  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      funnelStage: funnelStageToDb[stage],
      ...(shouldTag ? { tags: { push: funnelTag } } : {}),
    },
  });
  if (conversation && conversation.funnelStage !== funnelStageToDb[stage]) {
    await prisma.conversationStageChange
      .create({ data: { conversationId, fromStage: conversation.funnelStage, toStage: funnelStageToDb[stage], userId } })
      .catch(() => {});
  }
  revalidatePath("/admin/inbox");
  revalidatePath("/admin/crm");
}

export async function resolveConversationAdmin(conversationId: string, resolutionData?: { reason: string; notes?: string }) {
  const { userId } = await requireAdminSession();
  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      status: ConversationStatus.RESOLVED,
      resolutionReason: resolutionData?.reason ?? "Atendimento finalizado",
      resolutionNotes: resolutionData?.notes ?? null,
      resolvedAt: new Date(),
      resolvedByUserId: userId,
    },
  });
  revalidatePath("/admin/inbox");
  revalidatePath("/admin/crm");

  // Fire-and-forget — ver nota em resolveConversation (actions/inbox.ts).
  analyzeConversationQuality(conversationId).catch(() => {});
}

export async function reopenConversationAdmin(conversationId: string) {
  await requireAdminSession();
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: ConversationStatus.OPEN, resolvedAt: null, resolutionReason: null, resolutionNotes: null },
  });
  revalidatePath("/admin/inbox");
  revalidatePath("/admin/crm");
}

/** Reabre a mensagem mais recente do paciente como não lida — ver markConversationUnread (inbox.ts). */
/** Espelho de markConversationRead (inbox.ts) pro escopo admin. */
export async function markConversationReadAdmin(conversationId: string) {
  await requireAdminSession();
  await prisma.message.updateMany({
    where: { conversationId, direction: "INBOUND", readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/admin/inbox");
}

export async function markConversationUnreadAdmin(conversationId: string) {
  await requireAdminSession();
  const lastInbound = await prisma.message.findFirst({
    where: { conversationId, direction: "INBOUND" },
    orderBy: { createdAt: "desc" },
  });
  if (lastInbound) {
    await prisma.message.update({ where: { id: lastInbound.id }, data: { readAt: null } });
  }
  revalidatePath("/admin/inbox");
}

/** Espelho de togglePinConversation/muteConversation/archiveConversation
 * (inbox.ts) pro escopo admin. */
export async function togglePinConversationAdmin(conversationId: string, pinned: boolean) {
  await requireAdminSession();
  await prisma.conversation.update({ where: { id: conversationId }, data: { pinned } });
  revalidatePath("/admin/inbox");
}

export async function muteConversationAdmin(conversationId: string, until: Date | null) {
  await requireAdminSession();
  await prisma.conversation.update({ where: { id: conversationId }, data: { mutedUntil: until } });
  revalidatePath("/admin/inbox");
}

export async function archiveConversationAdmin(conversationId: string, archived: boolean) {
  await requireAdminSession();
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { archivedAt: archived ? new Date() : null },
  });
  revalidatePath("/admin/inbox");
}

export async function listCannedResponsesAdmin() {
  await requireAdminSession();
  return prisma.cannedResponse.findMany({
    orderBy: { shortcut: "asc" },
  });
}

/** Atalho criado pelo admin fica global (clinicId null) — visível em todas as clínicas,
 * já que essa tela não tem seletor de clínica específica. */
export async function createCannedResponseAdmin(shortcut: string, content: string) {
  await requireAdminSession();
  const normalizedShortcut = shortcut.trim().startsWith("/") ? shortcut.trim() : `/${shortcut.trim()}`;
  const trimmedContent = content.trim();
  if (normalizedShortcut === "/" || !trimmedContent) {
    throw new NoticeError("Preencha o atalho e o texto da resposta.");
  }

  try {
    return await prisma.cannedResponse.create({
      data: { clinicId: null, shortcut: normalizedShortcut, content: trimmedContent },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new NoticeError(`Já existe uma resposta rápida com o atalho "${normalizedShortcut}".`);
    }
    throw error;
  }
}

export async function updateCannedResponseAdmin(id: string, shortcut: string, content: string) {
  await requireAdminSession();
  const normalizedShortcut = shortcut.trim().startsWith("/") ? shortcut.trim() : `/${shortcut.trim()}`;
  const trimmedContent = content.trim();
  if (normalizedShortcut === "/" || !trimmedContent) {
    throw new NoticeError("Preencha o atalho e o texto da resposta.");
  }

  try {
    return await prisma.cannedResponse.update({
      where: { id },
      data: { shortcut: normalizedShortcut, content: trimmedContent },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new NoticeError(`Já existe uma resposta rápida com o atalho "${normalizedShortcut}".`);
    }
    throw error;
  }
}

export async function deleteCannedResponseAdmin(id: string) {
  await requireAdminSession();
  await prisma.cannedResponse.delete({ where: { id } });
}

export async function listClinicProceduresForAppointmentAdmin(clinicId: string, convenioId?: string) {
  await requireAdminSession();

  if (await hasHospitalBridgeIntegration(clinicId)) {
    const bridgeProcedures = await fetchBridgeProcedures(clinicId, convenioId ? Number(convenioId) : undefined);
    return bridgeProcedures.map((p) => adaptBridgeProcedureToPlainItem(clinicId, p));
  }

  const procedures = await prisma.clinicProcedure.findMany({
    where: { clinicId, clinic: { active: true } },
    include: { clinic: true, procedure: { include: { specialty: true } } },
    orderBy: { procedure: { name: "asc" } },
  });

  return procedures.map(toPlainClinicProcedureItem);
}

export async function listClinicDoctorsForAppointmentAdmin(clinicId: string) {
  await requireAdminSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgeDoctors(clinicId);
}

export async function listClinicConveniosForAppointmentAdmin(clinicId: string) {
  await requireAdminSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgeConvenios(clinicId);
}

export async function getClinicDoctorAgendaAdmin(clinicId: string, medicoId: number, date: string) {
  await requireAdminSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgeAgenda(clinicId, medicoId, date);
}

export async function listClinicPatientsForAppointmentAdmin(clinicId: string, query: string) {
  await requireAdminSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgePatients(clinicId, query);
}

/** Espelho de suggestIaReply (src/actions/inbox.ts) pro escopo admin — mesma
 * troca do stub de palavra-chave pelo Copilot real. */
export async function suggestIaReplyAdmin(conversationId: string, quotedMessageContent?: string): Promise<string> {
  const suggestions = await getReplySuggestionsAdmin(conversationId, quotedMessageContent);
  return suggestions[0] || "";
}

/** Desfaz "Devolver pra IA" (aviso com "Desfazer" no Chat): IA desligada de novo. */
export async function undoReactivateAiForConversationAdmin(conversationId: string) {
  await requireAdminSession();
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation) return { success: false, message: "Conversa não encontrada." };
  await prisma.conversation.update({ where: { id: conversationId }, data: { aiEnabled: false } });
  await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      type: "INTERNAL_NOTE",
      content: "↩️ Devolução pra IA desfeita — atendimento continua com a equipe.",
      status: "SENT",
    },
  });
  revalidatePath("/admin/inbox");
  return { success: true };
}

/** Responsável atual de cada conversa (pra "Desfazer" da atribuição em massa). */
export async function getConversationOwnersAdmin(conversationIds: string[]) {
  await requireAdminSession();
  return prisma.conversation.findMany({ where: { id: { in: conversationIds } }, select: { id: true, assignedUserId: true } });
}

/** Desfaz a atribuição em massa (admin). */
export async function restoreConversationOwnersAdmin(owners: { id: string; assignedUserId: string | null }[]) {
  await requireAdminSession();
  for (const o of owners) {
    if (o.assignedUserId) await assertAssigneeBelongsToConversationClinic(o.id, o.assignedUserId);
    await prisma.conversation.update({ where: { id: o.id }, data: { assignedUserId: o.assignedUserId } });
    await prisma.message.create({
      data: {
        conversationId: o.id,
        direction: "OUTBOUND",
        type: "INTERNAL_NOTE",
        content: "↩️ Atribuição em massa desfeita — conversa voltou para o responsável anterior.",
        status: "SENT",
      },
    });
  }
  revalidatePath("/admin/inbox");
  return { success: true, restored: owners.length };
}
