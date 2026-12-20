"use server";

import { finalizedTake } from "@/lib/finalized-page";
import { errorSummary } from "@/lib/safe-error";
import { applyAutoFunnelStage } from "@/lib/auto-funnel-stage-server";
import { recordBulkAccess, recordPatientAccess } from "@/lib/access-log-server";
import { phoneCheckResult, sharedPhoneChangeProblem } from "@/lib/shared-contact";
import { CONTACT_WITH_PROFILES, profileOf, profileWhere, upsertProfile } from "@/lib/contact-profile";
import { sortPatientList, type PatientSort } from "@/lib/patient-list";
import { CHAT_LIMIT_ENABLED } from "@/lib/chat-limit";
import { customLossReasonLabel } from "@/lib/loss-reasons";
import { maskForeignAssignee } from "@/lib/assignment-scope";
import { compareQueue } from "@/lib/queue-order";
import { getAttendantLoad } from "@/lib/attendant-load-server";

import { parseNewContactExtra, type NewContactExtra } from "@/lib/new-contact-extra";
import { revalidatePath } from "next/cache";
import { ConversationStatus, Prisma, type ConversationFunnelStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { NoticeError } from "@/lib/notice";
import { requireClinicSession } from "@/lib/session";
import { assertCanSendText, dispatchOutboundText, requireWhatsAppPhone } from "@/lib/outbound-dispatch";
import { whatsappService, formatToWhatsAppNumber, isValidWhatsAppNumber, fetchWhatsAppProfilePicture, type QuotedMessageRef } from "@/lib/whatsapp";
import { toPlainClinicProcedureItem } from "@/lib/serialize";
import { toChatContact, toChatMessage, departmentToDb, funnelStageToDb } from "@/lib/chat-crm-adapters";
import { attachSignedUrls, uploadWhatsAppMedia, getSignedMediaUrl, downloadWhatsAppMedia, formatDuration } from "@/lib/whatsapp-media";
import { sendWhatsAppMedia, sendWhatsAppAudio, sendWhatsAppContact, sendWhatsAppReaction, editWhatsAppMessage, deleteWhatsAppMessageForEveryone, getEvolutionConfig } from "@/lib/whatsapp";
import { BUDGET_SENT_TAG, SCHEDULED_TAG } from "@/lib/conversation-tags";
import { canEditMessage, canDeleteMessage } from "@/lib/message-edit";
import { transcribeAudio } from "@/lib/ai-transcription";
import { generateReplySuggestions } from "@/lib/ai-copilot";
import { hasHospitalBridgeIntegration, fetchBridgeProcedures, fetchBridgeDoctors, fetchBridgeAgenda, fetchBridgeConvenios, fetchBridgePatients, adaptBridgeProcedureToPlainItem } from "@/lib/hospital-bridge";
import { formatFileSize, formatCurrency } from "@/lib/format";
import { notifyInboxRealtime } from "@/lib/supabase-server";
import { APPOINTMENT_CONFIRMED_TEMPLATE, mentionsInvoiceRequest } from "@/lib/chat-messages";
import { isTeamQueueUser, formatAgentDisplayName } from "@/lib/team-queue";
import { assignmentSeenAtFor, assignOnReply } from "@/lib/conversation-assignment";
import { getAiAttendantConfig } from "@/lib/ai-attendant";
import { analyzeConversationQuality } from "@/lib/conversation-quality";
import { extractInvoiceData, type InvoiceData } from "@/lib/invoice-extraction";
import { privacyForConversation } from "@/lib/ai-privacy-context";
import { processDocumentMessage } from "@/lib/documents/document-processor";
import { validateExtractedDocument, type DocumentReviewData } from "@/lib/documents/document-validator";

const ALLOWED_MEDIA_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
const MAX_MEDIA_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB — mesma ordem de grandeza do limite de mídia do WhatsApp
const MESSAGE_PAGE_SIZE = 50;
const CONTACT_PHOTO_CACHE_DAYS = 30;
import type { Department, FunnelStage, InboxFilter } from "@/types/chat-crm";
import { applyMessageVariables } from "@/lib/format";
import { DEFAULT_CLOSING_MESSAGE, shouldSendClosingMessage } from "@/lib/closing-message";
import {
  sendMessageSchema,
  updateTagsSchema,
  type ConversationFilter,
} from "@/lib/schemas/inbox";

const ACTIVE_STATUSES: ConversationStatus[] = [ConversationStatus.OPEN, ConversationStatus.PENDING];


/** Cadastra um contato novo (ou reaproveita um já existente pelo telefone) e garante
 * uma conversa aberta dessa clínica com ele — pra atendente iniciar contato proativo,
 * sem precisar esperar o paciente mandar mensagem primeiro. */
export async function createContact(name: string, phone: string, extra?: NewContactExtra) {
  const { clinicId } = await requireClinicSession();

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
  // CPF/nascimento/convênio vão pro perfil DESTA clínica (ContactClinicProfile).
  const extraData = parseNewContactExtra(extra, existingContact?.clinicProfiles[0] ?? undefined);
  const contact = await prisma.contact.upsert({
    where: { phone: fullPhone },
    update: {},
    create: { phone: fullPhone, name: trimmedName },
  });
  await upsertProfile(prisma, contact.id, clinicId, extraData);

  // Trava consultiva por contactId dentro da transação: sem ela, duas requisições quase
  // simultâneas pro mesmo contato podiam ambas passar pelo "findFirst" antes de qualquer
  // "create" confirmar, e cada uma criava sua própria Conversation — o mesmo paciente
  // aparecendo em duas conversas diferentes na tela. A trava serializa esse trecho por
  // contato (contatos diferentes não se bloqueiam) e é liberada sozinha no fim da transação.
  const conversation = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${contact.id})::bigint)`;
    const existing = await tx.conversation.findFirst({
      where: { contactId: contact.id, clinicId },
    });
    if (existing) return existing;
    return tx.conversation.create({
      data: { clinicId, contactId: contact.id, status: "OPEN", lastMessageAt: new Date() },
    });
  });

  revalidatePath("/clinic/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return conversation.id;
}

/** F2 — antes de cadastrar, avisa se o número já existe (o Contact é compartilhado entre
 * clínicas; a conversa é desta clínica). null = número livre. */
export async function checkContactPhone(phone: string) {
  const { clinicId } = await requireClinicSession();
  const fullPhone = formatToWhatsAppNumber(phone);
  const contact = await prisma.contact.findUnique({
    where: { phone: fullPhone },
    select: { name: true, conversations: { where: { clinicId }, select: { id: true }, take: 1 } },
  });
  // Só avisa (com nome) se o paciente já é DESTA clínica; de outra, responde como livre.
  return phoneCheckResult(contact);
}

/** Uma linha por contato já cadastrado nesta clínica (cada um tem no máximo uma
 * conversa por clínica) — usado na aba "Contatos" pra buscar por nome/telefone/CPF. */
export async function listAllContacts(search?: string) {
  const { clinicId, userId } = await requireClinicSession();

  const conversations = await prisma.conversation.findMany({
    where: {
      clinicId,
      ...(search
        ? {
            contact: {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { phone: { contains: search } },
                profileWhere(clinicId, { cpf: { contains: search } }),
                profileWhere(clinicId, { convenio: { contains: search, mode: "insensitive" } }),
              ],
            },
          }
        : {}),
    },
    include: { contact: CONTACT_WITH_PROFILES },
    orderBy: { contact: { name: "asc" } },
  });
  // Lista com CPF e convênio: fica registrado quem abriu e quantos pacientes vieram.
  await recordBulkAccess({ clinicId, userId, action: search ? "BUSCOU_PACIENTES" : "LISTOU_PACIENTES", count: conversations.length });
  return buildContactRows(conversations, clinicId);
}

type ContactConversation = Prisma.ConversationGetPayload<{ include: { contact: typeof CONTACT_WITH_PROFILES } }>;

/** Linhas da tabela de Contatos — "Última Consulta" (data + médico) em 1 query só, pra
 * não virar N+1. Usado pela lista completa (busca do chat) e pela paginada (F3). */
async function buildContactRows(conversations: ContactConversation[], clinicId: string) {
  // "Última Consulta" (data + médico) em 1 query só, pra não virar N+1 (uma consulta
  // por linha da tabela) — mesmo estilo de batching já usado pro unreadCount em
  // listConversations. Reduz pra mais recente por telefone em memória (já vem
  // ordenado por data desc, então o primeiro que aparece por telefone é o mais recente).
  const phones = conversations.map((c) => c.contact.phone).filter((p): p is string => Boolean(p));
  const lastAppointmentByPhone = new Map<string, { date: Date; doctorName: string | null }>();
  if (phones.length > 0) {
    const appointments = await prisma.appointment.findMany({
      where: { patientPhone: { in: phones }, clinicProcedure: { clinicId } },
      select: { patientPhone: true, date: true, doctorName: true },
      orderBy: { date: "desc" },
    });
    for (const a of appointments) {
      if (!lastAppointmentByPhone.has(a.patientPhone)) {
        lastAppointmentByPhone.set(a.patientPhone, { date: a.date, doctorName: a.doctorName });
      }
    }
  }

  return conversations.map((conversation) => {
    const lastAppointment = conversation.contact.phone ? lastAppointmentByPhone.get(conversation.contact.phone) : undefined;
    const profile = profileOf(conversation.contact, clinicId);
    return {
      conversationId: conversation.id,
      name: conversation.contact.name,
      phone: conversation.contact.phone ?? "",
      cpf: profile.cpf,
      convenio: profile.convenio,
      preferredDoctor: profile.preferredDoctor,
      rg: profile.rg,
      birthDate: profile.birthDate ? profile.birthDate.toISOString().slice(0, 10) : null,
      address: profile.address,
      insuranceCardNumber: profile.insuranceCardNumber,
      notes: profile.notes,
      marketingConsentAt: profile.marketingConsentAt?.toISOString() ?? null,
      marketingConsentSource: profile.marketingConsentSource,
      guardianName: profile.guardianName,
      guardianRelationship: profile.guardianRelationship,
      guardianPhone: profile.guardianPhone,
      tags: conversation.tags,
      status: conversation.status,
      lastAppointment: lastAppointment
        ? {
            date: new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" }).format(lastAppointment.date),
            doctorName: lastAppointment.doctorName,
          }
        : null,
    };
  });
}

const CONTACTS_PAGE_SIZE = 50;

export type ContactsListParams = {
  q?: string;
  page?: number;
  convenio?: string;
  doctor?: string;
  /** NOVOS | TRIAGEM | ORCAMENTO | AGENDADO | FINALIZADO */
  stage?: string;
  /** id do atendente ou "sem_dono" */
  owner?: string;
  /** resolutionReason (link do relatório: "Por que as conversas terminaram") */
  reason?: string;
  sort?: PatientSort;
};

/** Monta o filtro e devolve TODAS as conversas que batem, já ordenadas (ver
 * sortPatientList) — a paginação/seleção acontece em cima disso. "Esperando resposta" =
 * conversa aberta cuja última mensagem (sem nota interna) é do paciente. */
async function filteredSortedConversations(clinicId: string, params: ContactsListParams) {
  const q = params.q?.trim();
  const qDigits = q?.replace(/\D/g, "");

  let doctorPhones: string[] | null = null;
  if (params.doctor) {
    const appts = await prisma.appointment.findMany({
      where: { clinicProcedure: { clinicId }, doctorName: { not: null } },
      select: { patientPhone: true, doctorName: true },
      orderBy: { date: "desc" },
    });
    const last = new Map<string, string>();
    for (const a of appts) if (!last.has(a.patientPhone)) last.set(a.patientPhone, a.doctorName ?? "");
    const target = params.doctor.toLowerCase();
    doctorPhones = [...last].filter(([, d]) => d.toLowerCase() === target).map(([phone]) => phone);
  }

  const contactFilters: Prisma.ContactWhereInput[] = [];
  if (q) {
    contactFilters.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        ...(qDigits && qDigits.length >= 3 ? [{ phone: { contains: qDigits } }, profileWhere(clinicId, { cpf: { contains: qDigits } })] : []),
        profileWhere(clinicId, { convenio: { contains: q, mode: "insensitive" } }),
      ],
    });
  }
  if (params.convenio) contactFilters.push(profileWhere(clinicId, { convenio: { equals: params.convenio, mode: "insensitive" } }));
  if (doctorPhones) contactFilters.push({ phone: { in: doctorPhones } });

  const stageFilter: Prisma.ConversationWhereInput =
    params.stage === "FINALIZADO"
      ? { status: "RESOLVED" }
      : params.stage && ["NOVOS", "TRIAGEM", "ORCAMENTO", "AGENDADO"].includes(params.stage)
        ? { status: { not: "RESOLVED" }, funnelStage: params.stage as ConversationFunnelStage }
        : {};
  const ownerFilter: Prisma.ConversationWhereInput =
    params.owner === "sem_dono" ? { assignedUserId: null } : params.owner ? { assignedUserId: params.owner } : {};

  const where: Prisma.ConversationWhereInput = {
    clinicId,
    ...stageFilter,
    ...ownerFilter,
    ...(params.reason ? { status: "RESOLVED", resolutionReason: params.reason } : {}),
    ...(contactFilters.length ? { contact: { AND: contactFilters } } : {}),
  };
  const all = await prisma.conversation.findMany({
    where,
    select: { id: true, status: true, lastMessageAt: true, createdAt: true, contact: { select: { name: true, phone: true, instagramUsername: true } } },
  });

  // Última mensagem (sem nota) de cada conversa aberta, numa consulta só.
  const openIds = all.filter((c) => c.status !== "RESOLVED").map((c) => c.id);
  const lastRows = openIds.length
    ? await prisma.$queryRaw<{ conversation_id: string; direction: string; created_at: Date }[]>`
        SELECT DISTINCT ON (conversation_id) conversation_id, direction::text AS direction, created_at
        FROM messages
        WHERE conversation_id = ANY(${openIds}) AND type <> 'INTERNAL_NOTE' AND deleted_at IS NULL
        ORDER BY conversation_id, created_at DESC`
    : [];
  const waitingSinceOf = new Map(lastRows.filter((r) => r.direction === "INBOUND").map((r) => [r.conversation_id, r.created_at]));

  const items = all.map((c) => ({
    id: c.id,
    name: c.contact.name,
    phone: c.contact.phone,
    instagramUsername: c.contact.instagramUsername,
    lastAt: c.lastMessageAt ?? c.createdAt,
    waitingSince: waitingSinceOf.get(c.id) ?? null,
  }));
  return sortPatientList(items, params.sort ?? "espera");
}

/** F3/N4 — tabela de Pacientes paginada no servidor (50 por página): busca, filtros
 * (convênio, médico da última consulta, etapa, atendente) e ordenação ("esperando
 * resposta" por padrão). */
export async function listContactsPage(params: ContactsListParams) {
  const { clinicId, userId } = await requireClinicSession();
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const sorted = await filteredSortedConversations(clinicId, params);
  await recordBulkAccess({ clinicId, userId, action: "LISTOU_PACIENTES", count: sorted.length });
  const total = sorted.length;
  const pageItems = sorted.slice((page - 1) * CONTACTS_PAGE_SIZE, page * CONTACTS_PAGE_SIZE);
  const ids = pageItems.map((i) => i.id);

  const found = await prisma.conversation.findMany({
    where: { id: { in: ids } },
    include: { contact: CONTACT_WITH_PROFILES, assignedUser: { select: { id: true, name: true, role: true, clinicId: true } } },
  });
  const byId = new Map(found.map((c) => [c.id, maskForeignAssignee(c, clinicId)]));
  const conversations = ids.map((id) => byId.get(id)!).filter(Boolean);

  // Paciente que está na agenda do sistema da clínica (recebeu lembrete da ponte).
  const tails = conversations.map((c) => (c.contact.phone ?? "").replace(/\D/g, "").slice(-8)).filter((t) => t.length === 8);
  const inClinicSystem = new Set(
    tails.length
      ? (
          await prisma.bridgeReminderLog.findMany({
            where: { clinicId, OR: tails.map((t) => ({ phone: { endsWith: t } })) },
            select: { phone: true },
          })
        ).map((r) => (r.phone ?? "").replace(/\D/g, "").slice(-8))
      : []
  );

  const base = await buildContactRows(conversations, clinicId);
  const waitingOf = new Map(pageItems.map((i) => [i.id, i.waitingSince]));
  const rows = base.map((row, i) => {
    const c = conversations[i];
    const tail = (c.contact.phone ?? "").replace(/\D/g, "").slice(-8);
    return {
      ...row,
      funnelStage: c.funnelStage,
      acquisitionChannel: c.acquisitionChannel,
      lastInteractionAt: (c.lastMessageAt ?? c.createdAt).toISOString(),
      waitingSince: waitingOf.get(c.id)?.toISOString() ?? null,
      attendant: c.assignedUser?.name ?? null,
      instagramUsername: c.contact.instagramUsername,
      // Foto já guardada no contato (WhatsApp ao abrir a conversa, ou Instagram) — sem buscar de novo.
      photoUrl: c.contact.photoUrl ?? null,
      inClinicSystem: tail.length === 8 && inClinicSystem.has(tail),
    };
  });
  return { rows, total, page, pageSize: CONTACTS_PAGE_SIZE };
}

/** "Selecionar todos os N do filtro": conversa, nome e telefone de todos os resultados
 * (não só da página) — base pra Enviar disparo / Atribuir em massa. */
export async function listContactsSelection(params: ContactsListParams) {
  const { clinicId, userId } = await requireClinicSession();
  const sorted = await filteredSortedConversations(clinicId, params);
  await recordBulkAccess({ clinicId, userId, action: "LISTOU_PACIENTES", count: sorted.length });
  return sorted.map((i) => ({ conversationId: i.id, name: i.name, phone: i.phone ?? "", instagramUsername: i.instagramUsername }));
}

/** Lista conversas-destino pra "Reencaminhar mensagem" — só da mesma clínica da
 * conversa de origem (nunca entre clínicas), excluindo a própria origem. */
export async function listForwardTargets(sourceConversationId: string, search?: string) {
  const { clinicId } = await requireClinicSession();
  await assertClinicOwnsConversation(sourceConversationId, clinicId);

  const conversations = await prisma.conversation.findMany({
    where: {
      clinicId,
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

export async function listConversations(
  filter: ConversationFilter,
  search?: string,
  assignedUserIdFilter?: string,
  /** Só para "resolved": quantas finalizadas trazer (ver finalized-page.ts). */
  limit?: number
) {
  const { clinicId, userId } = await requireClinicSession();

  // Com busca ativa, ignora o filtro de aba (fila) e procura em todas as
  // conversas da clínica — senão um contato salvo some da busca só por estar
  // finalizado, arquivado ou atribuído a outro atendente, fora da aba selecionada.
  const where = search
    ? { clinicId, archivedAt: filter === "archived" ? { not: null } : null }
    : filter === "archived"
      ? { clinicId, archivedAt: { not: null } }
      : filter === "mine"
        ? { clinicId, assignedUserId: userId, status: { in: ACTIVE_STATUSES }, archivedAt: null }
        : filter === "unassigned"
          ? { clinicId, assignedUserId: null, status: { in: ACTIVE_STATUSES }, archivedAt: null }
          : filter === "resolved"
            ? { clinicId, status: ConversationStatus.RESOLVED, archivedAt: null }
            : { clinicId, status: { in: ACTIVE_STATUSES }, archivedAt: null };

  const conversations = await prisma.conversation.findMany({
    where: {
      ...where,
      // Filtro rápido por atendente (seletor "Filtrar por Atendente" na fila) — só faz
      // sentido combinado com "todas"/"resolvidas"/"arquivadas" (o client não habilita
      // o seletor em "minhas"/"não atribuídas", onde já é redundante ou conflitante).
      ...(assignedUserIdFilter ? { assignedUserId: assignedUserIdFilter } : {}),
      ...(search
        ? {
            contact: {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { phone: { contains: search } },
                profileWhere(clinicId, { cpf: { contains: search } }),
              ],
            },
          }
        : {}),
    },
    include: {
      contact: CONTACT_WITH_PROFILES,
      assignedUser: { select: { id: true, name: true, role: true, clinicId: true } },
      // Expediente da clínica — usado pro cálculo de SLA em minutos úteis (ver
      // sla-calculator.ts); relacionamento de 1 linha, barato (não é o mesmo tipo de
      // custo do include de messages abaixo). Só businessHours: id/tradeName ficam de
      // fora de propósito — toChatContact usa esses dois só pra exibir "de qual clínica"
      // na visão do admin (que mistura várias juntas); aqui, no scope clínica, mostrar
      // isso em todo card seria redundante (a tela inteira já é só dessa clínica).
      clinic: { select: { businessHours: true } },
      // take: 3 (não 1) — a prévia da lista pula nota interna e mostra a última
      // mensagem de verdade (ver toChatContact em chat-crm-adapters.ts); raramente
      // há mais de 2 notas internas seguidas antes de uma mensagem real.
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
    // "pending" (aba "Pendentes"): mais antiga primeiro — combinado com o filtro de
    // direção abaixo e a ordenação por SLA em listChatContacts, prioriza quem está
    // esperando há mais tempo.
    orderBy: { lastMessageAt: filter === "pending" ? "asc" : "desc" },
    // Finalizadas só crescem: vêm as mais recentes, e o "Carregar mais" aumenta o limite.
    ...(filter === "resolved" ? { take: finalizedTake(limit) } : {}),
  });

  // Aba "Pendentes": mesma base de "todas" (status ativo), mas só quem realmente está
  // esperando resposta — última mensagem é do paciente. Filtro em memória, não query
  // nova: `messages[0]` já veio no include acima.
  const filteredConversations =
    filter === "pending" ? conversations.filter((c) => c.messages[0]?.direction === "INBOUND") : conversations;

  // Em lotes de 2000 IDs por vez — o Postgres rejeita a query acima de ~32767
  // parâmetros de bind, o que uma clínica com muitas conversas pode ultrapassar.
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

  // Responsável de outra clínica (dado antigo/erro) some: a conversa aparece sem dono e o nome não vaza.
  return filteredConversations.map((conversation) => ({
    ...maskForeignAssignee(conversation, clinicId),
    unreadCount: unreadByConversation.get(conversation.id) ?? 0,
  }));
}

/** Uma conversa no formato da lista do Chat — para abrir por link direto (?c=) uma conversa que
 * não está na aba atual (ex.: de outra atendente, finalizada ou arquivada). */
export async function getChatContact(conversationId: string) {
  const { clinicId, userId } = await requireClinicSession();
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      contact: CONTACT_WITH_PROFILES,
      assignedUser: { select: { id: true, name: true, role: true, clinicId: true } },
      clinic: { select: { businessHours: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 3,
        select: { type: true, content: true, mimeType: true, createdAt: true, direction: true },
      },
    },
  });
  if (!conversation || conversation.clinicId !== clinicId) return null;
  const unreadCount = await prisma.message.count({ where: { conversationId, direction: "INBOUND", readAt: null } });
  return toChatContact({ ...maskForeignAssignee(conversation, clinicId), unreadCount }, userId);
}

export async function getConversation(conversationId: string) {
  const { clinicId, userId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      contact: CONTACT_WITH_PROFILES,
      assignedUser: { select: { id: true, name: true, role: true, clinicId: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          senderUser: { select: { id: true, name: true } },
          quotedMessage: { include: { senderUser: { select: { id: true, name: true } } } },
        },
      },
    },
  });

  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }
  await recordPatientAccess({ clinicId, userId, conversationId, action: "ABRIU_CONVERSA" });

  return maskForeignAssignee(conversation, clinicId);
}

export async function markConversationRead(conversationId: string) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  await prisma.message.updateMany({
    where: { conversationId, direction: "INBOUND", readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/clinic/inbox");
}

/** Reabre a mensagem mais recente do paciente como não lida — usada quando o
 * atendente quer lembrar de voltar nessa conversa depois. */
export async function markConversationUnread(conversationId: string) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  const lastInbound = await prisma.message.findFirst({
    where: { conversationId, direction: "INBOUND" },
    orderBy: { createdAt: "desc" },
  });
  if (lastInbound) {
    await prisma.message.update({ where: { id: lastInbound.id }, data: { readAt: null } });
  }
  revalidatePath("/clinic/inbox");
}

/** Fixa/desfixa no topo da fila (menu do card) — só reordena dentro do mesmo
 * QUEUE_STATE_PRIORITY (ver inbox-layout.tsx), nunca por cima de urgência
 * clínica ou "sem dono". */
export async function togglePinConversation(conversationId: string, pinned: boolean) {
  const { clinicId } = await requireClinicSession();
  await assertClinicOwnsConversation(conversationId, clinicId);
  await prisma.conversation.update({ where: { id: conversationId }, data: { pinned } });
  revalidatePath("/clinic/inbox");
}

/** Corrige manualmente o canal de aquisição detectado na 1ª mensagem (ver
 * src/lib/acquisition.ts) — ex: paciente veio de anúncio mas escreveu "bom dia" sem o
 * texto pré-preenchido. `null` volta pra "não identificado". */
export async function updateConversationAcquisition(conversationId: string, channel: string | null) {
  const { clinicId } = await requireClinicSession();
  await assertClinicOwnsConversation(conversationId, clinicId);
  const value = channel?.trim().slice(0, 60) || null;
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { acquisitionChannel: value, ...(value ? {} : { acquisitionDetail: null, acquisitionAdId: null }) },
  });
  revalidatePath("/clinic/inbox");
}

/** Silencia notificação de mensagem nova (som/desktop) por um tempo — `until: null`
 * dessilencia. Não esconde o badge de não lida (ver toChatContact/isMuted). */
export async function muteConversation(conversationId: string, until: Date | null) {
  const { clinicId } = await requireClinicSession();
  await assertClinicOwnsConversation(conversationId, clinicId);
  await prisma.conversation.update({ where: { id: conversationId }, data: { mutedUntil: until } });
  revalidatePath("/clinic/inbox");
}

/** Tira da fila ativa sem mudar o status de atendimento — só aparece na aba
 * "Arquivadas" até desarquivar (manual, ou automático quando chega mensagem
 * nova do paciente — ver webhook route.ts). */
export async function archiveConversation(conversationId: string, archived: boolean) {
  const { clinicId } = await requireClinicSession();
  await assertClinicOwnsConversation(conversationId, clinicId);
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { archivedAt: archived ? new Date() : null },
  });
  revalidatePath("/clinic/inbox");
}

/** Busca a mensagem citada (botão "Responder") e monta a referência que a Evolution
 * API espera — só quando ela pertence à MESMA conversa (evita citar uma mensagem de
 * outro paciente por engano) e já tem `whatsappKeyId` confirmado. Sem isso, ou se a
 * mensagem nunca confirmou o key.id, retorna `undefined` — a mensagem sai normal,
 * sem citação, nunca trava o envio por causa disso. */
async function resolveQuotedRef(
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

export async function sendMessage(
  conversationId: string,
  content: string,
  isInternalNote = false,
  replyToMessageId?: string
) {
  const { clinicId, userId } = await requireClinicSession();
  const data = sendMessageSchema.parse({ conversationId, content });

  const conversation = await prisma.conversation.findUnique({
    where: { id: data.conversationId },
    include: { contact: CONTACT_WITH_PROFILES },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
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
      data: { lastMessageAt: new Date(), ...assignOnReply(conversation, userId, { internalNote: true }) },
    });
    revalidatePath("/clinic/inbox");
    notifyInboxRealtime(clinicId).catch(() => {});
    return note;
  }

  await assertCanSendText(conversation);
  const quotedRef =
    conversation.channel === "INSTAGRAM" || !conversation.contact.phone
      ? undefined
      : await resolveQuotedRef(data.conversationId, conversation.contact.phone, replyToMessageId);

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
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false, ...assignOnReply(conversation, userId) },
  });

  // Precisa esperar o envio de verdade (não fire-and-forget): numa função serverless
  // (Vercel), o processo pode ser encerrado assim que a resposta principal é mandada,
  // derrubando o ".then()" antes dele salvar o whatsappKeyId — bug real confirmado em
  // produção (mensagem chegava no paciente, mas nunca ficava editável nem casava os
  // acks de entrega/leitura, por faltar o key.id). Não trava a UI de forma perceptível
  // porque o envio já é rápido (~1s) e tem timeout curto (8s) lá dentro.
  try {
    const result = await dispatchOutboundText(conversation, data.content, "chat.outbound", quotedRef);
    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
    } else if (result.keyId) {
      await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
    }
  } catch {
    await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
  }
  // Valor enviado → Orçamento; "Agendado(a)…" → Agendado (src/lib/auto-funnel-stage.ts).
  await applyAutoFunnelStage(data.conversationId, data.content, userId);

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  return message;
}

/** Atendente anexa uma imagem ou PDF pra enviar ao paciente pelo WhatsApp. */
export async function sendMediaMessage(conversationId: string, formData: FormData) {
  const { clinicId, userId } = await requireClinicSession();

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
  if (!conversation || conversation.clinicId !== clinicId) {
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
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false, ...assignOnReply(conversation, userId) },
  });

  // Mesma URL assinada que a UI usa pra exibir — a Evolution API busca o arquivo nela.
  const signedUrl = await getSignedMediaUrl(uploaded.path);
  if (signedUrl) {
    // Await por robustez, não fire-and-forget — ver comentário em sendMessage.
    try {
      const result = await sendWhatsAppMedia(waPhone, signedUrl, file.type, file.name, caption, "chat.outbound.media", clinicId);
      if (!result.success && !result.skipped) {
        await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
      } else if (result.keyId) {
        await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
      }
    } catch {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
    }
  }

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return message;
}

/** Atendente grava um áudio no navegador e envia como mensagem de voz (PTT) real do WhatsApp. */
export async function sendAudioMessage(conversationId: string, formData: FormData) {
  const { clinicId, userId } = await requireClinicSession();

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
  if (!conversation || conversation.clinicId !== clinicId) {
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
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false, ...assignOnReply(conversation, userId) },
  });

  const signedUrl = await getSignedMediaUrl(uploaded.path);
  if (signedUrl) {
    // Await por robustez, não fire-and-forget — ver comentário em sendMessage.
    try {
      const result = await sendWhatsAppAudio(waPhone, signedUrl, "chat.outbound.audio", clinicId);
      if (!result.success && !result.skipped) {
        await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
      } else if (result.keyId) {
        await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
      }
    } catch {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
    }
  }

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return message;
}

/** Compartilha um cartão de contato (vCard nativo) com o paciente — sem `target`,
 * compartilha o contato da própria clínica (nome/telefone da Clinic da conversa);
 * com `target`, compartilha qualquer contato escolhido na lista (ver listAllContacts). */
export async function shareContact(conversationId: string, target?: { name: string; phone: string }) {
  const { clinicId, userId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { contact: CONTACT_WITH_PROFILES, clinic: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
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
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false, ...assignOnReply(conversation, userId) },
  });

  try {
    const result = await sendWhatsAppContact(
      waPhone,
      contactName,
      contactPhone,
      "chat.outbound.contact",
      clinicId
    );
    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
    } else if (result.keyId) {
      await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
    }
  } catch {
    await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
  }

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return message;
}

/** Reage (ou remove a reação) numa mensagem — sincroniza de verdade com o WhatsApp
 * do paciente (ver Message.agentReaction). Clicar de novo no mesmo emoji remove. */
export async function toggleReaction(messageId: string, emoji: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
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

  const result = await sendWhatsAppReaction(target, isRemoving ? "" : emoji, "chat.outbound.reaction", clinicId);
  if (!result.success && !result.skipped) {
    throw new NoticeError("Não foi possível enviar a reação.");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { agentReaction: isRemoving ? null : emoji },
  });

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return updated;
}

/** Marca/desmarca uma mensagem como favorita — só organização interna do CRM,
 * nunca sincroniza com o WhatsApp (ver Message.starredAt). */
export async function toggleStarred(messageId: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: true },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
    throw new NoticeError("Mensagem não encontrada");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { starredAt: message.starredAt ? null : new Date() },
  });

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  return updated;
}

/** Reencaminha o conteúdo de uma mensagem já existente pra outra conversa — sem o
 * selo nativo "Encaminhada" do WhatsApp (Evolution API não expõe forward de verdade),
 * é um reenvio do mesmo conteúdo. Só entre conversas da mesma clínica (ver
 * listForwardTargets). Reaproveita os mesmos envios do composer por dentro, então
 * fica registrado como mensagem nova de verdade na conversa de destino. */
export async function forwardMessage(messageId: string, targetConversationId: string) {
  const { clinicId } = await requireClinicSession();

  const source = await prisma.message.findUnique({ where: { id: messageId } });
  if (!source) {
    throw new NoticeError("Mensagem não encontrada");
  }
  await assertClinicOwnsConversation(source.conversationId, clinicId);
  await assertClinicOwnsConversation(targetConversationId, clinicId);

  if (source.type === "INTERNAL_NOTE") {
    throw new NoticeError("Nota interna não pode ser encaminhada.");
  }

  if (source.type === "TEXT") {
    return sendMessage(targetConversationId, source.content);
  }

  if (source.type === "CONTACT") {
    const [name, phone] = source.content.split(" — ");
    return shareContact(targetConversationId, { name, phone });
  }

  // ATTACHMENT / AUDIO — baixa o arquivo original do Storage e reenvia como mensagem nova.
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
    return sendAudioMessage(targetConversationId, formData);
  }
  return sendMediaMessage(targetConversationId, formData);
}

/** Reenvia uma mensagem OUTBOUND que falhou (texto, anexo ou áudio) — usa o mesmo
 * conteúdo/arquivo já salvo, sem precisar que o atendente redigite ou reanexe nada. */
export async function resendMessage(messageId: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
    return { success: false as const, error: "Mensagem não encontrada" };
  }
  if (message.direction !== "OUTBOUND" || message.type === "INTERNAL_NOTE") {
    return { success: false as const, error: "Essa mensagem não pode ser reenviada." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { status: "SENT" } });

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
    const result = await dispatchOutboundText(message.conversation, message.content, "chat.retry");
    if (!result.success && !result.skipped) {
      await prisma.message.update({ where: { id: messageId }, data: { status: "FAILED" } });
      return { success: false as const, error: "Falha ao reenviar. Verifique se o número do contato está correto." };
    }
    if (result.keyId) {
      await prisma.message.update({ where: { id: messageId }, data: { whatsappKeyId: result.keyId } });
    }
  }

  revalidatePath("/clinic/inbox");
  revalidatePath("/admin/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true as const };
}

/** Edita o texto de uma mensagem já enviada — ver regras em canEditMessage
 * (message-edit.ts). Atualiza no WhatsApp de verdade (Evolution API) antes de
 * gravar localmente; se a Evolution recusar, não salva o texto novo (senão a
 * tela mostraria uma edição que o paciente nunca viu). */
export async function editMessage(messageId: string, newText: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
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
    "chat.edit",
    clinicId
  );
  if (!result.success && !result.skipped) {
    return { success: false as const, error: "Não foi possível editar no WhatsApp. Tente novamente." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { content: trimmed, editedAt: new Date() } });
  revalidatePath("/clinic/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true as const };
}


/** "Apagar para todos": apaga no WhatsApp do paciente (Evolution) e marca a mensagem como
 * apagada no Chat — ver regras em canDeleteMessage. */
export async function deleteMessage(messageId: string) {
  const { clinicId } = await requireClinicSession();
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: CONTACT_WITH_PROFILES } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
    return { success: false as const, error: "Mensagem não encontrada." };
  }
  const check = canDeleteMessage(message);
  if (!check.ok) return { success: false as const, error: check.reason };
  if (message.conversation.channel === "INSTAGRAM" || !message.conversation.contact.phone) {
    return { success: false as const, error: "Apagar não está disponível para este contato." };
  }
  const result = await deleteWhatsAppMessageForEveryone(message.conversation.contact.phone, message.whatsappKeyId!, "chat.delete", clinicId);
  if (!result.success && !result.skipped) {
    return { success: false as const, error: "Não foi possível apagar no WhatsApp. Tente novamente." };
  }
  await prisma.message.update({ where: { id: messageId }, data: { deletedAt: new Date() } });
  revalidatePath("/clinic/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true as const };
}

/** Transcreve um áudio recebido — botão manual no balão (ver message-bubble.tsx),
 * nunca automático: é a atendente quem decide gastar a chamada de IA. Guarda o
 * resultado em Message.transcription pra não pagar de novo se reabrir a conversa. */
export async function transcribeMessageAudio(messageId: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { select: { clinicId: true } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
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

  const transcription = await transcribeAudio(buffer, message.mimeType || "audio/ogg", clinicId);
  if (!transcription) {
    return { success: false as const, error: "Não foi possível transcrever esse áudio. Tente de novo." };
  }

  await prisma.message.update({ where: { id: messageId }, data: { transcription } });
  return { success: true as const, transcription };
}

/** Extrai dados de nota fiscal (CPF/endereço/dependentes/valor) de uma mensagem de texto
 * do paciente, sob demanda — mesmo padrão de cache de transcribeMessageAudio acima. */
export async function extractMessageInvoiceData(messageId: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { select: { clinicId: true } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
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

/** Lê, mascara (Vault LGPD, ver lgpd-sanitizer.ts), extrai e valida um documento médico
 * (pedido de exame/receita/carteirinha) enviado por foto pelo paciente — sob demanda,
 * mesmo padrão de cache de extractMessageInvoiceData acima. A validação (Etapa 3) sempre
 * roda de novo mesmo em cache hit — é determinística e barata (sem chamada de IA), então
 * reflete o catálogo/convênios atuais da clínica em vez de ficar presa ao que existia no
 * dia da extração original. */
export async function processMessageDocument(messageId: string) {
  const { clinicId } = await requireClinicSession();

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { select: { clinicId: true, contact: { select: { name: true } } } } },
  });
  if (!message || message.conversation.clinicId !== clinicId) {
    return { success: false as const, error: "Mensagem não encontrada." };
  }
  if (message.type !== "ATTACHMENT" || !message.mediaPath || !message.mimeType?.startsWith("image/")) {
    return { success: false as const, error: "Esta mensagem não tem uma imagem de documento pra analisar." };
  }

  const cached = (message.extractedDocumentData as DocumentReviewData | null)?.extracted ?? null;
  // Aproximação pra legibilidade em cache hit — rawOcrText nunca é persistido de
  // propósito (ver nota em document-processor.ts), então num re-processamento (ex:
  // catálogo mudou) usa o tamanho do que foi extraído como proxy do que tinha no
  // texto bruto original.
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
      clinicId,
    });
    if (!processed) {
      return { success: false as const, error: "Não foi possível ler o documento. Tente de novo." };
    }
    extracted = processed.extracted;
    rawOcrTextLength = processed.rawOcrText.length;
  }

  const validation = await validateExtractedDocument(clinicId, extracted, rawOcrTextLength);
  const data: DocumentReviewData = { extracted, validation };

  await prisma.message.update({ where: { id: messageId }, data: { extractedDocumentData: data } });
  return { success: true as const, data };
}

/** Sugestões de resposta pro Copilot do atendente (ver ai-copilot.ts) — nunca
 * envia nada sozinho, só devolve rascunhos pro atendente escolher. */
export async function getReplySuggestions(conversationId: string, quotedMessageContent?: string): Promise<string[]> {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, clinic: { select: { tradeName: true, name: true } } },
  });
  if (!conversation || conversation.clinicId !== clinicId) return [];

  return generateReplySuggestions(
    conversationId,
    clinicId,
    conversation.clinic.tradeName || conversation.clinic.name,
    quotedMessageContent
  );
}

/** Carga do atendente (conversas esperando resposta dele) — só aviso, ver attendant-load.ts. */
export async function getAttendantCapacity() {
  const { userId } = await requireClinicSession();
  return getAttendantLoad(userId);
}

/** Minutos desde a última mensagem da conversa mais antiga parada em "Não Atribuídas" —
 * usado pra piscar a aba e alertar o atendente quando tem paciente esperando há muito
 * tempo sem ninguém assumir. `null` quando não há nenhuma conversa não atribuída. */
/** Contador da aba "Não Atribuídas" (C3) — mesmo filtro de getOldestUnassignedWaitMinutes. */
export async function getUnassignedCount() {
  const { clinicId } = await requireClinicSession();
  return prisma.conversation.count({ where: { clinicId, assignedUserId: null, status: { in: ACTIVE_STATUSES }, archivedAt: null } });
}

export async function getOldestUnassignedWaitMinutes() {
  const { clinicId } = await requireClinicSession();
  const oldest = await prisma.conversation.findFirst({
    where: { clinicId, assignedUserId: null, status: { in: ACTIVE_STATUSES }, archivedAt: null },
    orderBy: { lastMessageAt: "asc" },
    select: { lastMessageAt: true },
  });
  if (!oldest?.lastMessageAt) return null;
  return Math.floor((Date.now() - oldest.lastMessageAt.getTime()) / 60000);
}

/** Contador ambiente da aba "Pendentes" (badge visível mesmo em outra aba) — quantas
 * conversas ativas têm a última mensagem vinda do paciente, ainda sem resposta. SQL
 * cru (não Prisma comum) de propósito: contar isso com o client normal exigiria
 * buscar as mensagens de TODA conversa ativa a cada poll, o mesmo tipo de query
 * pesada em Egress que listConversations evita com take:3 — aqui nem isso, só a
 * contagem. DISTINCT ON aproveita o índice já existente em
 * Message(conversationId, createdAt) pra achar a direção da última mensagem de cada
 * conversa direto no Postgres. Mesmo padrão de $queryRaw/$executeRaw já usado neste
 * arquivo (ver trava de contato em createOrGetConversation). */
export async function getPendingCount() {
  const { clinicId } = await requireClinicSession();
  const result = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count FROM (
      SELECT DISTINCT ON (m.conversation_id) m.direction
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      WHERE c.clinic_id = ${clinicId}
        AND c.status IN ('OPEN', 'PENDING')
        AND c.archived_at IS NULL
      ORDER BY m.conversation_id, m.created_at DESC
    ) last_messages
    WHERE direction = 'INBOUND'
  `;
  return Number(result[0]?.count ?? 0);
}

/** Contadores da fila do Chat numa chamada só (antes eram 5 server actions por
 * atualização, executadas em fila pelo Next.js — a lista e as mensagens esperavam). */
export async function getInboxStats() {
  await requireClinicSession();
  const [capacity, unassignedWaitMinutes, unassignedCount, pendingCount, unseenAssignments] = await Promise.all([
    getAttendantCapacity(),
    getOldestUnassignedWaitMinutes(),
    getUnassignedCount(),
    getPendingCount(),
    getUnseenAssignmentNotifications(),
  ]);
  return { capacity, unassignedWaitMinutes, unassignedCount, pendingCount, unseenAssignments };
}

/** Conversas atribuídas a mim (transferência ou atribuição manual do admin) que eu
 * ainda não abri — busca independente da aba selecionada, pra tocar som/notificar
 * mesmo se o atendente estiver em "Não Atribuídas" ou numa conversa diferente
 * quando a atribuição chegar (ver refreshContacts em chat-crm-app.tsx). */
export async function getUnseenAssignmentNotifications() {
  const { clinicId, userId } = await requireClinicSession();
  const conversations = await prisma.conversation.findMany({
    where: { clinicId, assignedUserId: userId, assignmentSeenAt: null, status: { in: ACTIVE_STATUSES } },
    select: { id: true, contact: { select: { name: true } } },
  });
  return conversations.map((c) => ({ conversationId: c.id, contactName: c.contact.name }));
}

/** Chamado ao abrir a conversa — some com o selo de "atribuição não vista" assim
 * que o atendente de fato olha pra ela. Não faz nada se a conversa não é dela
 * (ex: ela abriu uma conversa da fila geral só pra espiar, sem se atribuir). */
export async function markAssignmentSeen(conversationId: string) {
  const { clinicId, userId } = await requireClinicSession();
  await prisma.conversation.updateMany({
    where: { id: conversationId, clinicId, assignedUserId: userId, assignmentSeenAt: null },
    data: { assignmentSeenAt: new Date() },
  });
}

type ClaimResult = { success: true } | { success: false; message: string; /** Outra pessoa já é dona. */ taken?: boolean };

export async function claimConversation(conversationId: string): Promise<ClaimResult> {
  const { clinicId, userId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { assignedUser: { select: { id: true, name: true, role: true, clinicId: true } } },
  });

  if (!conversation || conversation.clinicId !== clinicId) {
    return { success: false, message: "Conversa não encontrada." };
  }

  // Responsável de outra clínica não conta: a conversa é tratada como sem dono.
  const owned = maskForeignAssignee(conversation, clinicId);
  if (owned.assignedUserId && owned.assignedUserId !== userId) {
    const assignedName = owned.assignedUser?.name || "outro atendente";
    return {
      success: false,
      taken: true,
      message: `Esta conversa já foi assumida por ${assignedName}.`,
    };
  }

  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, maxConcurrentChats: true, role: true },
  });
  const userName = currentUser?.name || "Atendente";
  const maxLimit = currentUser?.maxConcurrentChats ?? 5;

  const activeCount = await prisma.conversation.count({
    where: {
      assignedUserId: userId,
      status: "OPEN",
      id: { not: conversationId },
    },
  });

  if (CHAT_LIMIT_ENABLED && activeCount >= maxLimit && currentUser?.role !== "ADMIN") {
    return {
      success: false,
      message: `Limite de atendimentos atingido: você já possui ${activeCount}/${maxLimit} conversas abertas. Finalize um atendimento antes de assumir novos pacientes.`,
    };
  }

  // Só grava se o dono ainda for o que lemos: duas atendentes clicando juntas não ficam com a mesma conversa.
  const claimed = await prisma.conversation.updateMany({
    where: { id: conversationId, clinicId, assignedUserId: conversation.assignedUserId },
    data: {
      assignedUserId: userId,
      assignedAt: new Date(),
      status: "OPEN",
      assignmentSeenAt: assignmentSeenAtFor(userId, userId),
    },
  });
  if (claimed.count === 0) {
    return { success: false, taken: true, message: "Esta conversa acabou de ser assumida por outra pessoa." };
  }

  await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      type: "INTERNAL_NOTE",
      content: `🔒 Atendimento assumido por ${userName}.`,
      status: "SENT",
      senderUserId: userId,
    },
  });

  revalidatePath("/clinic/inbox");
  revalidatePath("/clinic/crm");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true };
}

/** "Pegar próximo sem dono": assume a primeira conversa sem responsável na ordem da fila.
 * Fica de fora quem a IA está atendendo e quem já foi respondido. */
export async function claimNextUnassigned(): Promise<{ success: true; conversationId: string } | { success: false; message: string }> {
  const candidates = (await listChatContacts("nao_atribuidas"))
    .filter((c) => c.queueState !== "IA_ATENDENDO" && c.queueState !== "AGUARDANDO_PACIENTE")
    .sort(compareQueue);
  for (const c of candidates) {
    const result = await claimConversation(c.id);
    if (result.success) return { success: true, conversationId: c.id };
    if (!result.taken) return result;
  }
  return { success: false, message: "Nenhum paciente sem dono esperando resposta agora." };
}

/** "Devolver pra IA" — reativa o atendimento automático numa conversa que um humano
 * assumiu. Gap real: antes de existir isso, uma vez que `aiEnabled` virava false (humano
 * respondeu, ou paciente recusou/escalou), não tinha NENHUM jeito de reativar a IA.
 * Não pula o consentimento LGPD: se o paciente nunca aceitou (aiConsentStatus !==
 * ACCEPTED), só liga `aiEnabled` — a próxima mensagem dele cai de novo no fluxo normal
 * de consentimento do webhook (ver route.ts), não duplica essa lógica aqui. */
export async function reactivateAiForConversation(conversationId: string) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation || conversation.clinicId !== clinicId) {
    return { success: false, message: "Conversa não encontrada." };
  }

  const aiConfig = await getAiAttendantConfig(clinicId);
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

  revalidatePath("/clinic/inbox");
  revalidatePath("/clinic/crm");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true };
}

export async function transferConversation(
  conversationId: string,
  targetUserId: string,
  department?: Department
) {
  const { clinicId, userId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });

  if (!conversation || conversation.clinicId !== clinicId) {
    return { success: false, message: "Conversa não encontrada." };
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { name: true, maxConcurrentChats: true, role: true, clinicId: true, clinic: { select: { tradeName: true } } },
  });

  // Atendente de outra clínica é tratado como inexistente (mesma resposta) — não revela
  // que o id existe e não deixa a conversa ser entregue a alguém de fora.
  if (!targetUser || targetUser.clinicId !== clinicId) {
    return { success: false, message: "Atendente de destino não encontrado." };
  }

  const isTeamQueue = isTeamQueueUser(targetUser);

  const actingUser = isTeamQueue
    ? await prisma.user.findUnique({ where: { id: userId }, select: { name: true } })
    : null;

  if (!isTeamQueue) {
    const maxLimit = targetUser.maxConcurrentChats ?? 5;
    const activeCount = await prisma.conversation.count({
      where: {
        assignedUserId: targetUserId,
        status: "OPEN",
        id: { not: conversationId },
      },
    });

    if (CHAT_LIMIT_ENABLED && activeCount >= maxLimit && targetUser.role !== "ADMIN") {
      return {
        success: false,
        message: `Limite atingido: ${targetUser.name} já possui ${activeCount}/${maxLimit} conversas abertas.`,
      };
    }
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      assignedUserId: isTeamQueue ? null : targetUserId,
      assignedAt: isTeamQueue ? null : new Date(),
      assignmentSeenAt: isTeamQueue ? null : assignmentSeenAtFor(targetUserId, userId),
      ...(department ? { department: departmentToDb[department] } : {}),
    },
  });

  await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      type: "INTERNAL_NOTE",
      content: isTeamQueue
        ? `🔄 Conversa devolvida para a fila de "Não Atribuídas" por ${actingUser?.name || "Atendente"}.`
        : `🔒 Conversa transferida para ${targetUser.name}.`,
      status: "SENT",
      senderUserId: userId,
    },
  });

  revalidatePath("/clinic/inbox");
  revalidatePath("/clinic/crm");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true };
}

export async function assignConversationToMe(conversationId: string) {
  const result = await claimConversation(conversationId);
  if (!result.success) {
    throw new NoticeError(result.message);
  }
}

/** "Assumir Conversa" — reatribui à força pra quem está logado, mesmo que já tenha
 * dono (diferente de assignConversationToMe/claimConversation, que recusa nesse caso).
 * Reaproveita transferConversation por inteiro: checa limite de capacidade, grava a
 * nota de auditoria ("🔒 Conversa transferida para {nome}.") e já notifica em tempo
 * real — só preenche o destino com o próprio usuário. Mesmo formato de retorno
 * ({success, message}) de claimConversation/transferConversation, pro client tratar
 * do mesmo jeito (ver handleTakeOverConversation em chat-crm-app.tsx). */
export async function takeOverConversation(conversationId: string) {
  const { userId } = await requireClinicSession();
  return transferConversation(conversationId, userId);
}

const REASON_LABELS: Record<string, string> = {
  AGENDAMENTO_CONCLUIDO: "🎟️ Agendamento Concluído",
  CONFIRMACAO_AGENDA: "📅 Confirmação de Agenda",
  AGENDAMENTO_REMARCADO: "🔁 Agendamento Remarcado",
  DUVIDA_ESCLARECIDA: "💡 Dúvida Esclarecida / Informações",
  ORCAMENTO_ENVIADO: "💲 Orçamento Enviado",
  SEM_RESPOSTA: "⏳ Paciente Não Respondeu / Inativo",
  AGENDAMENTO_CANCELADO: "🚫 Agendamento Cancelado",
  CANCELAMENTO: "❌ Cancelamento / Desistência",
  ENCAMINHADO: "🔄 Encaminhado para Outro Setor",
  ADMINISTRATIVO: "🏥 Administrativo (médico ou equipe da clínica)",
  PERDA_PRECO: "❌ Perdido — preço",
  PERDA_CONVENIO: "❌ Perdido — convênio não atendido",
  PERDA_HORARIO: "❌ Perdido — horário/agenda",
  PERDA_OUTRO: "❌ Perdido — outro motivo",
  ATENDIDO_NO_CELULAR: "📱 Atendido pelo Celular (fora da plataforma)",
  INATIVIDADE: "⌛ Finalizado por inatividade (automático)",
  ATENDIMENTO_CONCLUIDO: "✅ Conversa já tinha terminado (automático)",
};

export async function resolveConversation(
  conversationId: string,
  resolutionData?: { reason: string; notes?: string; sendClosing?: boolean }
) {
  const { clinicId, userId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, status: true, clinic: { select: { closingMessageEnabled: true, closingMessageText: true } } },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  // Idempotência: um duplo clique no botão "Finalizar Atendimento" (resposta lenta
  // do servidor + sem `disabled` durante o await, ver inbox-layout.tsx) chamava isto
  // duas vezes antes do modal fechar, gerando duas notas internas idênticas no mesmo
  // minuto (confirmado em produção: 17 pares duplicados encontrados no histórico).
  // Já estar RESOLVED é o sinal de que a primeira chamada já fez o trabalho.
  if (conversation.status === "RESOLVED") {
    return;
  }

  // Despedida automática (src/lib/closing-message.ts) — antes de marcar RESOLVED, pelo
  // mesmo caminho do envio normal. Falha no envio nunca impede de finalizar.
  if (conversation.clinic.closingMessageEnabled && resolutionData?.sendClosing !== false) {
    const text = conversation.clinic.closingMessageText?.trim() || DEFAULT_CLOSING_MESSAGE;
    const now = new Date();
    const [lastInbound, recentOutbound] = await Promise.all([
      prisma.message.findFirst({ where: { conversationId, direction: "INBOUND" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      prisma.message.findMany({
        where: { conversationId, direction: "OUTBOUND", type: { not: "INTERNAL_NOTE" }, createdAt: { gte: new Date(now.getTime() - 30 * 60_000) } },
        select: { content: true, createdAt: true },
      }),
    ]);
    const ok = shouldSendClosingMessage({
      enabled: true,
      text,
      requested: true, // desmarcado no modal já saiu no if acima
      reason: resolutionData?.reason || "DUVIDA_ESCLARECIDA",
      lastInboundAt: lastInbound?.createdAt ?? null,
      recentOutbound: recentOutbound.map((m) => ({ content: m.content ?? "", createdAt: m.createdAt })),
      now,
    });
    if (ok) await sendMessage(conversationId, text).catch((e) => console.error("[despedida] falha ao enviar:", errorSummary(e)));
  }

  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true },
  });
  const userName = currentUser?.name || "Atendente";
  const reasonKey = resolutionData?.reason || "DUVIDA_ESCLARECIDA";
  const customLoss = customLossReasonLabel(reasonKey);
  const reasonLabel = REASON_LABELS[reasonKey] || (customLoss ? `❌ Perdido — ${customLoss}` : reasonKey);

  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      status: "RESOLVED",
      resolutionReason: reasonKey,
      resolutionNotes: resolutionData?.notes || null,
      resolvedAt: new Date(),
      resolvedByUserId: userId,
      // Quem finaliza fica como dona — senão a conversa reabre com quem nem atendeu.
      assignedUserId: userId,
    },
  });

  await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      type: "INTERNAL_NOTE",
      content: `🏁 Atendimento finalizado por ${userName} • Motivo: ${reasonLabel}${resolutionData?.notes ? `\n\nObs: ${resolutionData.notes}` : ""}`,
      status: "SENT",
      senderUserId: userId,
    },
  });

  revalidatePath("/clinic/inbox");
  revalidatePath("/clinic/crm");

  // Fire-and-forget — auditoria de qualidade (FRT/TTR/sentimento) nunca deve atrasar o
  // atendente fechando o atendimento (ver analyzeConversationQuality).
  analyzeConversationQuality(conversationId).catch(() => {});
}

export async function reopenConversation(conversationId: string) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: "OPEN" },
  });
  revalidatePath("/clinic/inbox");
}

export async function updateConversationTags(conversationId: string, tags: string[]) {
  const { clinicId } = await requireClinicSession();
  const data = updateTagsSchema.parse({ conversationId, tags });

  const conversation = await prisma.conversation.findUnique({
    where: { id: data.conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  await prisma.conversation.update({
    where: { id: data.conversationId },
    data: { tags: data.tags },
  });
  revalidatePath("/clinic/inbox");
}

/** Corrige nome/CPF do paciente a partir do painel do chat — o Contact é
 * compartilhado entre clínicas (chave é o telefone), então a checagem de posse
 * é feita pela conversa (clinicId) e não pelo Contact em si. */
export async function updateContactInfo(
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
    marketingConsent?: boolean;
    guardianName?: string;
    guardianRelationship?: string;
    guardianPhone?: string;
  }
) {
  const { clinicId, userId } = await requireClinicSession();

  const trimmedName = data.name.trim();
  if (trimmedName.length < 2) {
    return { success: false as const, error: "Informe o nome do paciente." };
  }

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, contactId: true, contact: { select: { phone: true } } },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    return { success: false as const, error: "Conversa não encontrada" };
  }
  await recordPatientAccess({ clinicId, userId, conversationId, action: "EDITOU_CADASTRO" });

  let fullPhone: string | undefined;
  if (data.phone !== undefined) {
    fullPhone = formatToWhatsAppNumber(data.phone);
    if (!isValidWhatsAppNumber(fullPhone)) {
      return { success: false as const, error: "Telefone inválido. Informe com DDD e 9 dígitos (ex: 77999998888)." };
    }
    // Cadastro compartilhado: trocar o número aqui mudaria para onde a OUTRA clínica escreve.
    if (fullPhone !== conversation.contact.phone) {
      const otherClinicConversations = await prisma.conversation.count({ where: { contactId: conversation.contactId, clinicId: { not: clinicId } } });
      const problem = sharedPhoneChangeProblem({ currentPhone: conversation.contact.phone, newPhone: fullPhone, otherClinicConversations });
      if (problem) return { success: false as const, error: problem };
    }
  }

  try {
    await prisma.contact.update({
      where: { id: conversation.contactId },
      data: { name: trimmedName, ...(fullPhone ? { phone: fullPhone } : {}) },
    });
    // Dados cadastrais: só no perfil DESTA clínica. undefined = campo não veio nesse submit.
    const opt = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
    await upsertProfile(prisma, conversation.contactId, clinicId, {
      cpf: data.cpf === undefined ? null : data.cpf.trim() || null,
      convenio: opt(data.convenio),
      preferredDoctor: opt(data.preferredDoctor),
      rg: opt(data.rg),
      birthDate: data.birthDate === undefined ? undefined : data.birthDate ? new Date(`${data.birthDate}T00:00:00.000Z`) : null,
      address: opt(data.address),
      insuranceCardNumber: opt(data.insuranceCardNumber),
      notes: opt(data.notes),
      guardianName: opt(data.guardianName),
      guardianRelationship: opt(data.guardianRelationship),
      guardianPhone: data.guardianPhone === undefined ? undefined : data.guardianPhone.replace(/\D/g, "") || null,
      ...(data.marketingConsent === undefined
        ? {}
        : data.marketingConsent
          ? { marketingConsentAt: new Date(), marketingConsentSource: "recepcao" }
          : { marketingConsentAt: null, marketingConsentSource: null }),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false as const, error: "Esse telefone já está cadastrado em outro contato." };
    }
    throw error;
  }
  revalidatePath("/clinic/inbox");
  return { success: true as const };
}

/** Busca (e cacheia) a foto de perfil do WhatsApp do contato dessa conversa.
 * Chamada sob demanda pelo client pra cada contato sem foto ainda — não faz
 * parte de listChatContacts pra não travar o carregamento da fila numa
 * chamada de rede por contato. Se já tiver uma foto cacheada há menos de
 * CONTACT_PHOTO_CACHE_DAYS, retorna ela direto sem bater na Evolution API de
 * novo (foto de perfil raramente muda, e "sem foto" também fica cacheado
 * pra não tentar de novo a cada render). */
export async function refreshContactPhoto(conversationId: string) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, contact: { select: { id: true, phone: true, photoUrl: true, photoUpdatedAt: true } } },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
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

  const photoUrl = await fetchWhatsAppProfilePicture(contact.phone, clinicId);
  await prisma.contact.update({
    where: { id: contact.id },
    data: { photoUrl, photoUpdatedAt: new Date() },
  });
  return photoUrl;
}

/** Versão "achatada" (sem Decimal) de listClinicProcedures, para o atalho
 * "Criar Agendamento" no painel do contato — chamado direto do client.
 * convenioId (bridge) só afeta o preço exibido — sem ele, mostra o do Particular. */
export async function listClinicProceduresForAppointment(convenioId?: string) {
  const { clinicId } = await requireClinicSession();

  if (await hasHospitalBridgeIntegration(clinicId)) {
    const bridgeProcedures = await fetchBridgeProcedures(clinicId, convenioId ? Number(convenioId) : undefined);
    return bridgeProcedures.map((p) => adaptBridgeProcedureToPlainItem(clinicId, p));
  }

  const items = await prisma.clinicProcedure.findMany({
    where: { clinicId },
    include: { procedure: true },
    orderBy: { procedure: { name: "asc" } },
  });
  return items.map(toPlainClinicProcedureItem);
}

/** Só clínicas com integração hospitalar (bridge) têm médico específico
 * no agendamento rápido — as demais do marketplace não têm esse conceito, retorna vazio. */
export async function listClinicDoctorsForAppointment() {
  const { clinicId } = await requireClinicSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgeDoctors(clinicId);
}

/** Idem — lista de convênios pra escolher no agendamento hospitalar. */
export async function listClinicConveniosForAppointment() {
  const { clinicId } = await requireClinicSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgeConvenios(clinicId);
}

/** Só pra clínicas com integração hospitalar — as demais não têm agenda por médico aqui. */
export async function getClinicDoctorAgenda(medicoId: number, date: string) {
  const { clinicId } = await requireClinicSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgeAgenda(clinicId, medicoId, date);
}

/** Idem — busca paciente já cadastrado no sistema hospitalar por nome, pra reaproveitar
 * o cadastro em vez de criar um novo a cada agendamento. */
export async function listClinicPatientsForAppointment(query: string) {
  const { clinicId } = await requireClinicSession();
  if (!(await hasHospitalBridgeIntegration(clinicId))) return [];
  return fetchBridgePatients(clinicId, query);
}

export async function listCannedResponses() {
  const { clinicId } = await requireClinicSession();
  return prisma.cannedResponse.findMany({
    where: { OR: [{ clinicId }, { clinicId: null }] },
    orderBy: { shortcut: "asc" },
  });
}

/** Cadastra um atalho de resposta rápida pra essa clínica (ex: "/horarios"). */
export async function createCannedResponse(shortcut: string, content: string) {
  const { clinicId } = await requireClinicSession();
  const normalizedShortcut = shortcut.trim().startsWith("/") ? shortcut.trim() : `/${shortcut.trim()}`;
  const trimmedContent = content.trim();
  if (normalizedShortcut === "/" || !trimmedContent) {
    throw new NoticeError("Preencha o atalho e o texto da resposta.");
  }

  try {
    return await prisma.cannedResponse.create({
      data: { clinicId, shortcut: normalizedShortcut, content: trimmedContent },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new NoticeError(`Já existe uma resposta rápida com o atalho "${normalizedShortcut}".`);
    }
    throw error;
  }
}

/** Só edita/apaga atalho da própria clínica — nunca um global (clinicId null)
 * nem de outra clínica, mesmo sabendo o id. */
async function assertOwnCannedResponse(id: string, clinicId: string) {
  const existing = await prisma.cannedResponse.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) {
    throw new NoticeError("Resposta rápida não encontrada.");
  }
}

export async function updateCannedResponse(id: string, shortcut: string, content: string) {
  const { clinicId } = await requireClinicSession();
  await assertOwnCannedResponse(id, clinicId);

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

export async function deleteCannedResponse(id: string) {
  const { clinicId } = await requireClinicSession();
  await assertOwnCannedResponse(id, clinicId);
  await prisma.cannedResponse.delete({ where: { id } });
}

const INBOX_FILTER_TO_CONVERSATION_FILTER: Record<InboxFilter, ConversationFilter> = {
  minhas: "mine",
  nao_atribuidas: "unassigned",
  todas: "all",
  pendentes: "pending",
  finalizadas: "resolved",
  arquivadas: "archived",
};

/** Camada visual do módulo de atendimento (src/components/chat/) — mesmo dado de
 * listConversations, mapeado para o formato Contact usado pelo design novo. */
export async function listChatContacts(filter: InboxFilter, search?: string, assignedUserIdFilter?: string, limit?: number) {
  const { userId } = await requireClinicSession();
  const conversations = await listConversations(INBOX_FILTER_TO_CONVERSATION_FILTER[filter], search, assignedUserIdFilter, limit);
  const contacts = conversations.map((c) => toChatContact(c, userId));
  // Aba "Pendentes": crítico (maior tempo útil de espera) primeiro — mais preciso que
  // ordenar só por lastMessageAt cru, já que o SLA pula noite/fim de semana.
  if (filter === "pendentes") contacts.sort((a, b) => b.sla.waitingMinutes - a.sla.waitingMinutes);
  return contacts;
}

async function assertClinicOwnsConversation(conversationId: string, clinicId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }
}

/** Só as `MESSAGE_PAGE_SIZE` mensagens mais recentes — o histórico completo de
 * conversas antigas pode ter milhares de linhas, carregar tudo a cada poll de
 * 5s é o gargalo que motivou essa paginação. Mais antigas via getOlderChatMessages. */
export async function getChatMessages(conversationId: string) {
  const { clinicId, userId } = await requireClinicSession();
  await assertClinicOwnsConversation(conversationId, clinicId);
  await recordPatientAccess({ clinicId, userId, conversationId, action: "ABRIU_CONVERSA" });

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

/** Página anterior (mais antiga) do histórico, a partir do id da mensagem mais
 * antiga já carregada na tela — usado pelo botão "Carregar mensagens anteriores". */
export async function getOlderChatMessages(conversationId: string, beforeMessageId: string) {
  const { clinicId } = await requireClinicSession();
  await assertClinicOwnsConversation(conversationId, clinicId);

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

export async function listChatAgents() {
  const { clinicId } = await requireClinicSession();
  const users = await prisma.user.findMany({
    where: { clinicId, role: "CLINIC", active: true, isAttendant: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return users.map((user) => ({ id: user.id, name: formatAgentDisplayName(user.name), avatar: "", role: "Equipe da clínica" }));
}

/** Histórico clínico do contato (consultas/exames já realizados ou agendados),
 * casado por telefone dentro da própria clínica — Appointment não tem FK para
 * Contact porque o fluxo público de agendamento não exige login/cadastro prévio. */
export async function getChatContactHistory(conversationId: string) {
  const { clinicId, userId } = await requireClinicSession();
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true, contact: { select: { phone: true } } },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }
  await recordPatientAccess({ clinicId, userId, conversationId, action: "ABRIU_CONVERSA" });
  // Contato de Instagram (sem telefone) não tem como casar com agendamento.
  if (!conversation.contact.phone) return [];

  const appointments = await prisma.appointment.findMany({
    where: { patientPhone: conversation.contact.phone, clinicProcedure: { clinicId } },
    include: { clinicProcedure: { include: { procedure: true } } },
    orderBy: { date: "desc" },
    take: 10,
  });

  // CONFIRMED e NO_SHOW ganham status próprios (não colapsam mais em "agendada"/"cancelada")
  // pra aparecerem distintos no histórico — ver patient-record-sheet.tsx.
  const statusMap = { PENDING: "agendada", CONFIRMED: "confirmada", COMPLETED: "concluida", CANCELLED: "cancelada", NO_SHOW: "no_show" } as const;
  // `Appointment.date` é @db.Date, sempre meia-noite UTC (mesmo motivo do `timeZone: "UTC"`
  // já usado no formatador abaixo) — compara contra meia-noite UTC de hoje, nunca `new Date()`
  // puro, pra não repetir o bug de fuso já corrigido em outros lugares (ver bridge-reminders.ts).
  const todayUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

  return appointments.map((appointment) => {
    const effectivePrice = appointment.clinicProcedure.promotionalPrice ?? appointment.clinicProcedure.price;
    return {
      id: appointment.id,
      specialty: appointment.clinicProcedure.procedure.name,
      doctor: appointment.timeSlot ? `Horário: ${appointment.timeSlot}` : "Ordem de chegada",
      date: new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" }).format(appointment.date),
      status: statusMap[appointment.status],
      // 0 = "valor sob consulta" no catálogo (ver getSpecialtyStartingPrices em search.ts) — não é
      // um preço de verdade, então não mostra "R$ 0,00" no histórico.
      price: Number(effectivePrice) > 0 ? formatCurrency(effectivePrice.toString()) : undefined,
      preparationInstructions: appointment.clinicProcedure.procedure.preparationInstructions ?? undefined,
      isUpcoming: appointment.date.getTime() >= todayUtc.getTime() && (appointment.status === "PENDING" || appointment.status === "CONFIRMED"),
    };
  });
}

/** Galeria de "Documentos & Exames" da ficha do paciente (PDFs, fotos de exame,
 * pedidos médicos trocados por WhatsApp) — Message.type ATTACHMENT/AUDIO daquela
 * conversa. Uma conversa = um paciente nesta clínica (ver createOrGetConversation),
 * não precisa varrer outras conversas. attachSignedUrls já existe (mesma função usada
 * pro histórico de mensagens) — só reaproveita. */
export async function listContactMedia(conversationId: string) {
  const { clinicId, userId } = await requireClinicSession();
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }
  await recordPatientAccess({ clinicId, userId, conversationId, action: "ABRIU_CONVERSA" });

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

async function userBelongsToClinic(userId: string, clinicId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { clinicId: true } });
  return user?.clinicId === clinicId;
}

export async function assignConversationToUser(conversationId: string, targetUserId: string) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }
  if (!(await userBelongsToClinic(targetUserId, clinicId))) {
    throw new NoticeError("Atendente de destino não encontrado.");
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { assignedUserId: targetUserId, assignedAt: new Date() },
  });
  revalidatePath("/clinic/inbox");
}

export async function updateConversationFunnelStage(conversationId: string, stage: FunnelStage) {
  const { clinicId, userId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { contact: CONTACT_WITH_PROFILES, clinic: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  // Tag automática ao entrar em Orçamento/Agendado (ver conversation-tags.ts) — ajuda
  // o gerenciamento de leads na fila sem precisar abrir o funil pra ver a etapa.
  const funnelTag = stage === "orcamento" ? BUDGET_SENT_TAG : stage === "agendado" ? SCHEDULED_TAG : null;
  const shouldTag = funnelTag && !conversation.tags.includes(funnelTag);

  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      funnelStage: funnelStageToDb[stage],
      ...(shouldTag ? { tags: { push: funnelTag } } : {}),
    },
  });
  // N1: histórico de etapa (com autor) pra linha do tempo da ficha do paciente.
  if (conversation.funnelStage !== funnelStageToDb[stage]) {
    await prisma.conversationStageChange
      .create({ data: { conversationId, fromStage: conversation.funnelStage, toStage: funnelStageToDb[stage], userId } })
      .catch(() => {});
  }

  if (stage === "agendado") {
    // Se a atendente já mandou alguma mensagem manual pro paciente há pouco tempo,
    // ela já está confirmando na mão — mandar essa automática por cima só duplica.
    // Bug real (relatado com print): paciente recebia a confirmação manual da
    // atendente e, segundos depois, essa automática genérica em cima, às vezes
    // com o nome errado (usava o nome do Contact, que pode ser só o nome de
    // usuário salvo do WhatsApp em vez do nome real do paciente).
    const recentHumanMessage = await prisma.message.findFirst({
      where: {
        conversationId,
        direction: "OUTBOUND",
        senderUserId: { not: null },
        createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
      },
    });

    if (!recentHumanMessage && conversation.contact.phone) {
      const appointment = await prisma.appointment.findFirst({
        where: {
          patientPhone: { endsWith: conversation.contact.phone.slice(-11) },
          status: { in: ["PENDING", "CONFIRMED"] },
        },
        orderBy: { createdAt: "desc" },
        include: { clinicProcedure: { include: { procedure: true } } },
      });

      // Nome do agendamento (digitado por alguém no ato de agendar) é mais confiável
      // que o nome do Contact, que em conversas iniciadas pelo paciente às vezes é só
      // o nome de usuário/perfil do WhatsApp dele, não o nome real.
      const patientFirstName = (appointment?.patientName || conversation.contact.name).split(" ")[0];
      const clinicName = conversation.clinic.tradeName;
      const procedureName = appointment?.clinicProcedure.procedure.name || "Consulta";

      const confirmMessage = applyMessageVariables(APPOINTMENT_CONFIRMED_TEMPLATE, {
        nome: patientFirstName,
        clinica: clinicName,
        procedimento: procedureName,
      });

      const message = await prisma.message.create({
        data: { conversationId, direction: "OUTBOUND", content: confirmMessage, status: "SENT" },
      });

      // Await + status real — mesmo motivo de sempre (fire-and-forget não sobrevive
      // ao encerramento da função serverless na Vercel, e sem o whatsappKeyId real
      // essa mensagem nunca ficaria editável nem casaria os acks de entrega/leitura).
      try {
        const result = await whatsappService.sendMessage(
          conversation.contact.phone,
          confirmMessage,
          "appointment.confirmed.crm_kanban",
          clinicId
        );
        if (!result.success && !result.skipped) {
          await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } });
        } else if (result.keyId) {
          await prisma.message.update({ where: { id: message.id }, data: { whatsappKeyId: result.keyId } });
        }
      } catch {
        await prisma.message.update({ where: { id: message.id }, data: { status: "FAILED" } }).catch(() => {});
      }
    }
  }

  revalidatePath("/clinic/inbox");
}

export async function updateConversationDepartment(conversationId: string, department: Department) {
  const { clinicId } = await requireClinicSession();

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { clinicId: true },
  });
  if (!conversation || conversation.clinicId !== clinicId) {
    throw new NoticeError("Conversa não encontrada");
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { department: departmentToDb[department] },
  });
  revalidatePath("/clinic/inbox");
}

/** Botão "Melhorar com IA" do composer — 1 sugestão direto na caixa de texto.
 * Antes era um stub com busca de palavra-chave fixa, nunca chamava IA de
 * verdade; agora reaproveita o Copilot real (ver getReplySuggestions/
 * ai-copilot.ts), só pegando a primeira sugestão. */
export async function suggestIaReply(conversationId: string, quotedMessageContent?: string): Promise<string> {
  const suggestions = await getReplySuggestions(conversationId, quotedMessageContent);
  return suggestions[0] || "";
}

/** Desfaz "Devolver pra IA" (aviso com "Desfazer" no Chat): IA desligada de novo. */
export async function undoReactivateAiForConversation(conversationId: string) {
  const { clinicId } = await requireClinicSession();
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation || conversation.clinicId !== clinicId) {
    return { success: false, message: "Conversa não encontrada." };
  }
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
  revalidatePath("/clinic/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true };
}

/** Responsável atual de cada conversa (pra "Desfazer" da atribuição em massa). */
export async function getConversationOwners(conversationIds: string[]) {
  const { clinicId } = await requireClinicSession();
  return prisma.conversation.findMany({
    where: { id: { in: conversationIds }, clinicId },
    select: { id: true, assignedUserId: true },
  });
}

/** Desfaz a atribuição em massa: devolve cada conversa ao responsável anterior (ou a
 * nenhum) e registra nota interna. */
export async function restoreConversationOwners(owners: { id: string; assignedUserId: string | null }[]) {
  const { clinicId } = await requireClinicSession();
  const allowed = await prisma.conversation.findMany({
    where: { id: { in: owners.map((o) => o.id) }, clinicId },
    select: { id: true },
  });
  const ok = new Set(allowed.map((c) => c.id));
  const ownerIds = [...new Set(owners.map((o) => o.assignedUserId).filter((id): id is string => !!id))];
  const clinicUsers = new Set(
    (await prisma.user.findMany({ where: { id: { in: ownerIds }, clinicId }, select: { id: true } })).map((u) => u.id)
  );
  owners = owners.filter((o) => ok.has(o.id) && (o.assignedUserId === null || clinicUsers.has(o.assignedUserId)));
  for (const o of owners) {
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
  revalidatePath("/clinic/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true, restored: owners.length };
}

/** Estado do WhatsApp da clínica (instância Evolution) pro aviso no topo do Chat —
 * crítica 14/10/2026: com o número caído/restrito a atendente digitava sem saber que
 * nada saía. "unknown" (sem instância própria ou falha na consulta) não mostra aviso:
 * melhor não alarmar por falha de checagem. */
export async function getWhatsappChannelStatus(): Promise<"open" | "down" | "unknown"> {
  const { clinicId } = await requireClinicSession();
  // Clínica na API oficial: o número não depende de celular conectado.
  if (await prisma.whatsappCloudAccount.findFirst({ where: { clinicId, active: true }, select: { id: true } })) return "open";
  const { apiUrl, apiKey, instanceName } = await getEvolutionConfig(clinicId);
  if (!apiUrl || !apiKey || !instanceName) return "unknown";
  try {
    const res = await fetch(`${apiUrl.replace(/\/$/, "")}/instance/connectionState/${instanceName}`, {
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return "unknown";
    const data = (await res.json()) as { instance?: { state?: string } };
    const state = data.instance?.state;
    if (state === "open") return "open";
    if (state === "close") return "down";
    return "unknown"; // "connecting" etc. — transitório
  } catch {
    return "unknown";
  }
}
