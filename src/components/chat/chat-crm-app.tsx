"use client";

import { checkSessionAfterError } from "@/lib/session-guard-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  listChatContacts,
  getChatContact,
  listChatAgents,
  getChatMessages,
  getOlderChatMessages,
  getChatContactHistory,
  listContactMedia,
  sendMessage,
  sendMediaMessage,
  updateConversationTags,
  updateConversationFunnelStage,
  updateContactInfo,
  refreshContactPhoto,
  assignConversationToUser,
  claimConversation,
  claimNextUnassigned,
  takeOverConversation,
  reactivateAiForConversation,
  undoReactivateAiForConversation,
  getConversationOwners,
  restoreConversationOwners,
  transferConversation,
  getWhatsappChannelStatus,
  resolveConversation,
  reopenConversation,
  listCannedResponses,
  createCannedResponse,
  updateCannedResponse,
  deleteCannedResponse,
  createContact,
  checkContactPhone,
  listClinicProceduresForAppointment,
  listClinicDoctorsForAppointment,
  listClinicConveniosForAppointment,
  getClinicDoctorAgenda,
  listClinicPatientsForAppointment,
  suggestIaReply,
  markConversationRead,
  markConversationUnread,
  togglePinConversation,
  updateConversationAcquisition,
  muteConversation,
  archiveConversation,
  sendAudioMessage,
  shareContact,
  listAllContacts,
  toggleReaction,
  toggleStarred,
  listForwardTargets,
  forwardMessage,
  resendMessage,
  getUnseenAssignmentNotifications,
  getInboxStats,
  markAssignmentSeen,
  editMessage,
  deleteMessage,
  transcribeMessageAudio,
  extractMessageInvoiceData,
  processMessageDocument,
  getReplySuggestions,
} from "@/actions/inbox";
import {
  listChatContactsAdmin,
  getChatContactAdmin,
  listChatAgentsAdmin,
  getChatMessagesAdmin,
  getOlderChatMessagesAdmin,
  getChatContactHistoryAdmin,
  listContactMediaAdmin,
  sendMessageAdmin,
  sendMediaMessageAdmin,
  updateConversationTagsAdmin,
  updateConversationFunnelStageAdmin,
  updateContactInfoAdmin,
  refreshContactPhotoAdmin,
  assignConversationToUserAdmin,
  claimConversationAdmin,
  reactivateAiForConversationAdmin,
  undoReactivateAiForConversationAdmin,
  getConversationOwnersAdmin,
  restoreConversationOwnersAdmin,
  transferConversationAdmin,
  resolveConversationAdmin,
  reopenConversationAdmin,
  listCannedResponsesAdmin,
  createCannedResponseAdmin,
  updateCannedResponseAdmin,
  deleteCannedResponseAdmin,
  createContactAdmin,
  checkContactPhoneAdmin,
  listClinicProceduresForAppointmentAdmin,
  listClinicDoctorsForAppointmentAdmin,
  listClinicConveniosForAppointmentAdmin,
  getClinicDoctorAgendaAdmin,
  listClinicPatientsForAppointmentAdmin,
  suggestIaReplyAdmin,
  listClinicsForReassignment,
  updateConversationClinicAdmin,
  markConversationReadAdmin,
  markConversationUnreadAdmin,
  togglePinConversationAdmin,
  muteConversationAdmin,
  archiveConversationAdmin,
  sendAudioMessageAdmin,
  shareContactAdmin,
  listAllContactsAdmin,
  toggleReactionAdmin,
  toggleStarredAdmin,
  listForwardTargetsAdmin,
  forwardMessageAdmin,
  resendMessageAdmin,
  getUnseenAssignmentNotificationsAdmin,
  getInboxStatsAdmin,
  markAssignmentSeenAdmin,
  getOutboundFromDeviceStatsAdmin,
  editMessageAdmin,
  deleteMessageAdmin,
  transcribeMessageAudioAdmin,
  extractMessageInvoiceDataAdmin,
  processMessageDocumentAdmin,
  getReplySuggestionsAdmin,
  openGlpiTicketAdmin,
  listGlpiEntitiesAdmin,
  updateContactGlpiEntity,
} from "@/actions/admin-inbox";
import { sendBookingConfirmation } from "@/actions/booking-confirmation";
import { toast } from "sonner";
import { useInboxRealtime } from "@/hooks/use-inbox-realtime";
import { shouldRefreshFinalized } from "@/lib/crm-load";
import { playNotificationSound } from "@/lib/notification-sound";
import { formatFileSize } from "@/lib/format";
import {
  requestNotificationPermission,
  showDesktopNotification,
  updateTabTitleUnreadCount,
} from "@/lib/browser-notifications";
import { InboxLayout } from "./inbox-layout";
import { CRMKanban } from "./crm-kanban";
import { FINALIZED_PAGE_SIZE, hasMoreFinalized, nextFinalizedLimit } from "@/lib/finalized-page";
import { BudgetFollowupPanel } from "./budget-followup-panel";
import type { NewContactExtra } from "@/lib/new-contact-extra";
import { NewContactDialog } from "./new-contact-dialog";
import { getClinicDefaultTicket } from "@/actions/clinic";
import { isOfficialWhatsappActive, sendReopenTemplate } from "@/actions/cloud-reopen";
import type { Agent, Contact, FunnelStage, InboxFilter, Message, UpdatePatientData } from "@/types/chat-crm";
import { errorMessage } from "@/lib/error-message";

type Scope = "clinic" | "admin";
type View = "inbox" | "crm";

type ListChatContactsFn = (
  filter: InboxFilter,
  search?: string,
  clinicId?: string,
  assignedUserIdFilter?: string,
  /** Só para "finalizadas": quantas trazer (ver finalized-page.ts). */
  limit?: number
) => Promise<Contact[]>;

const ACTIONS_BY_SCOPE = {
  clinic: {
    listChatContacts: ((filter, search, _clinicId, assignedUserIdFilter, limit) =>
      listChatContacts(filter, search, assignedUserIdFilter, limit)) as ListChatContactsFn,
    getChatContact: (id: string) => getChatContact(id),
    listChatAgents: () => listChatAgents(),
    getChatMessages: (id: string) => getChatMessages(id),
    getOlderChatMessages: (id: string, beforeId: string) => getOlderChatMessages(id, beforeId),
    getChatContactHistory: (id: string) => getChatContactHistory(id),
    listContactMedia: (id: string) => listContactMedia(id),
    sendMessage: (id: string, text: string, note?: boolean, replyToMessageId?: string) =>
      sendMessage(id, text, note, replyToMessageId),
    sendMediaMessage: (id: string, formData: FormData) => sendMediaMessage(id, formData),
    updateConversationTags: (id: string, tags: string[]) => updateConversationTags(id, tags),
    updateConversationFunnelStage: (id: string, stage: FunnelStage) => updateConversationFunnelStage(id, stage),
    updateContactInfo: (id: string, data: UpdatePatientData) => updateContactInfo(id, data),
    refreshContactPhoto: (id: string) => refreshContactPhoto(id),
    assignConversationToUser: (id: string, userId: string | null) => assignConversationToUser(id, userId ?? ""),
    resolveConversation: (id: string, data?: { reason: string; notes?: string; sendClosing?: boolean }) => resolveConversation(id, data),
    reopenConversation: (id: string) => reopenConversation(id),
    listCannedResponses: () => listCannedResponses(),
    createCannedResponse: (shortcut: string, content: string) => createCannedResponse(shortcut, content),
    updateCannedResponse: (id: string, shortcut: string, content: string) => updateCannedResponse(id, shortcut, content),
    deleteCannedResponse: (id: string) => deleteCannedResponse(id),
    suggestIaReply: (id: string, quotedMessageContent?: string) => suggestIaReply(id, quotedMessageContent),
    markConversationRead: (id: string) => markConversationRead(id),
    markConversationUnread: (id: string) => markConversationUnread(id),
    togglePinConversation: (id: string, pinned: boolean) => togglePinConversation(id, pinned),
    muteConversation: (id: string, until: Date | null) => muteConversation(id, until),
    archiveConversation: (id: string, archived: boolean) => archiveConversation(id, archived),
    sendAudioMessage: (id: string, formData: FormData) => sendAudioMessage(id, formData),
    shareContact: (id: string, target?: { name: string; phone: string }) => shareContact(id, target),
    listAllContacts: (search?: string) => listAllContacts(search),
    toggleReaction: (id: string, emoji: string) => toggleReaction(id, emoji),
    toggleStarred: (id: string) => toggleStarred(id),
    listForwardTargets: (id: string, search?: string) => listForwardTargets(id, search),
    forwardMessage: (id: string, targetConversationId: string) => forwardMessage(id, targetConversationId),
    resendMessage: (id: string) => resendMessage(id),
    getUnseenAssignmentNotifications: () => getUnseenAssignmentNotifications(),
    markAssignmentSeen: (id: string) => markAssignmentSeen(id),
    editMessage: (id: string, text: string) => editMessage(id, text),
    deleteMessage: (id: string) => deleteMessage(id),
    transcribeMessageAudio: (id: string) => transcribeMessageAudio(id),
    extractMessageInvoiceData: (id: string) => extractMessageInvoiceData(id),
    processMessageDocument: (id: string) => processMessageDocument(id),
    getReplySuggestions: (id: string) => getReplySuggestions(id),
  },
  admin: {
    listChatContacts: ((filter, search, clinicId, _assignedUserIdFilter, limit) =>
      listChatContactsAdmin(filter, search, clinicId, limit)) as ListChatContactsFn,
    getChatContact: (id: string) => getChatContactAdmin(id),
    listChatAgents: () => listChatAgentsAdmin(),
    getChatMessages: (id: string) => getChatMessagesAdmin(id),
    getOlderChatMessages: (id: string, beforeId: string) => getOlderChatMessagesAdmin(id, beforeId),
    getChatContactHistory: (id: string) => getChatContactHistoryAdmin(id),
    listContactMedia: (id: string) => listContactMediaAdmin(id),
    sendMessage: (id: string, text: string, note?: boolean, replyToMessageId?: string) =>
      sendMessageAdmin(id, text, note, replyToMessageId),
    sendMediaMessage: (id: string, formData: FormData) => sendMediaMessageAdmin(id, formData),
    updateConversationTags: (id: string, tags: string[]) => updateConversationTagsAdmin(id, tags),
    updateConversationFunnelStage: (id: string, stage: FunnelStage) => updateConversationFunnelStageAdmin(id, stage),
    updateContactInfo: (id: string, data: UpdatePatientData) => updateContactInfoAdmin(id, data),
    refreshContactPhoto: (id: string) => refreshContactPhotoAdmin(id),
    assignConversationToUser: (id: string, userId: string | null) => assignConversationToUserAdmin(id, userId),
    resolveConversation: (id: string, data?: { reason: string; notes?: string; sendClosing?: boolean }) => resolveConversationAdmin(id, data),
    reopenConversation: (id: string) => reopenConversationAdmin(id),
    listCannedResponses: () => listCannedResponsesAdmin(),
    createCannedResponse: (shortcut: string, content: string) => createCannedResponseAdmin(shortcut, content),
    updateCannedResponse: (id: string, shortcut: string, content: string) => updateCannedResponseAdmin(id, shortcut, content),
    deleteCannedResponse: (id: string) => deleteCannedResponseAdmin(id),
    suggestIaReply: (id: string, quotedMessageContent?: string) => suggestIaReplyAdmin(id, quotedMessageContent),
    markConversationRead: (id: string) => markConversationReadAdmin(id),
    markConversationUnread: (id: string) => markConversationUnreadAdmin(id),
    togglePinConversation: (id: string, pinned: boolean) => togglePinConversationAdmin(id, pinned),
    muteConversation: (id: string, until: Date | null) => muteConversationAdmin(id, until),
    archiveConversation: (id: string, archived: boolean) => archiveConversationAdmin(id, archived),
    sendAudioMessage: (id: string, formData: FormData) => sendAudioMessageAdmin(id, formData),
    shareContact: (id: string, target?: { name: string; phone: string }) => shareContactAdmin(id, target),
    listAllContacts: (search?: string) => listAllContactsAdmin(search),
    toggleReaction: (id: string, emoji: string) => toggleReactionAdmin(id, emoji),
    toggleStarred: (id: string) => toggleStarredAdmin(id),
    listForwardTargets: (id: string, search?: string) => listForwardTargetsAdmin(id, search),
    forwardMessage: (id: string, targetConversationId: string) => forwardMessageAdmin(id, targetConversationId),
    resendMessage: (id: string) => resendMessageAdmin(id),
    getUnseenAssignmentNotifications: () => getUnseenAssignmentNotificationsAdmin(),
    markAssignmentSeen: (id: string) => markAssignmentSeenAdmin(id),
    editMessage: (id: string, text: string) => editMessageAdmin(id, text),
    deleteMessage: (id: string) => deleteMessageAdmin(id),
    transcribeMessageAudio: (id: string) => transcribeMessageAudioAdmin(id),
    extractMessageInvoiceData: (id: string) => extractMessageInvoiceDataAdmin(id),
    processMessageDocument: (id: string) => processMessageDocumentAdmin(id),
    getReplySuggestions: (id: string) => getReplySuggestionsAdmin(id),
  },
};

interface ChatCrmAppProps {
  scope: Scope;
  basePath: string;
  view: View;
  /** Só existe no scope="clinic" — segmenta o canal Realtime (ver
   * useInboxRealtime) pra essa clínica não ouvir mudanças de outras. */
  clinicId?: string;
  /** Canal do Realtime, calculado no servidor (HMAC — auditoria B5). */
  realtimeTopic?: string | null;
}

export function ChatCrmApp({ scope, basePath, view, realtimeTopic }: ChatCrmAppProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const actions = ACTIONS_BY_SCOPE[scope];

  const [filterTab, setFilterTab] = useState<InboxFilter>("nao_atribuidas");
  /** Seletor "Filtrar por Atendente" — "" = todos. Só faz sentido em "todas" /
   * "finalizadas" / "arquivadas" (em "minhas" já sou eu, "não atribuídas" não tem
   * dono), então zera sozinho ao trocar pra uma dessas abas (ver handleFilterTabChange). */
  const [agentFilter, setAgentFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [quickReplies, setQuickReplies] = useState<{ id: string; shortcut: string; content: string }[]>([]);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(searchParams.get("c"));
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);

  const totalUnreadRef = useRef(0);
  const isFirstLoadRef = useRef(true);
  /** IDs de conversas com atribuição ainda não vista já notificadas nesta sessão —
   * evita repetir som/notificação a cada poll de 5s enquanto ela continuar sem abrir. */
  const notifiedAssignmentIdsRef = useRef<Set<string>>(new Set());
  const attemptedPhotoFetchRef = useRef<Set<string>>(new Set());
  const photoFetchQueueRef = useRef<string[]>([]);
  const isDrainingPhotoQueueRef = useRef(false);
  const contactCacheRef = useRef<Map<string, Contact>>(new Map());
  /** Sempre reflete o selectedContactId MAIS RECENTE, síncrono — ao contrário do
   * valor capturado no closure de refreshMessages (que fica congelado no momento
   * da chamada). Usado só pra descartar respostas atrasadas (ver refreshMessages). */
  const selectedContactIdRef = useRef(selectedContactId);
  selectedContactIdRef.current = selectedContactId;
  /** Começa true: abrir a tela de chat não deve escolher uma conversa sozinho (só a
   * barra lateral), a menos que tenha link direto pra uma (searchParams "c" na URL,
   * que já entra no selectedContactId inicial e passa direto pelo "if (current)"
   * abaixo). Também fica true logo depois do ESC fechar a conversa, pelo mesmo
   * motivo. Some assim que a atendente seleciona qualquer conversa (selectContact)
   * ou troca de aba/clínica (aí sim é esperado mostrar a primeira do contexto novo). */
  const suppressAutoSelectRef = useRef(true);

  const [attendantCapacity, setAttendantCapacity] = useState<{ awaiting: number; level: "ok" | "busy" | "high" } | null>(null);
  // Só no painel da clínica (o admin já tem o status das instâncias na tela dele).
  const [channelStatus, setChannelStatus] = useState<"open" | "down" | "unknown">("unknown");
  useEffect(() => {
    if (scope === "admin") return;
    let alive = true;
    const check = () => getWhatsappChannelStatus().then((s) => alive && setChannelStatus(s)).catch(() => {});
    check();
    const t = setInterval(check, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [scope]);
  const [officialWhatsapp, setOfficialWhatsapp] = useState(false);
  useEffect(() => {
    if (scope === "admin") return;
    isOfficialWhatsappActive().then(setOfficialWhatsapp).catch(() => {});
  }, [scope]);
  const [availableClinics, setAvailableClinics] = useState<{ id: string; tradeName: string }[]>([]);
  /** GLPI (help desk interno) só faz sentido pras conversas da própria TIVDC, não
   * das clínicas médicas — acha o id dela na mesma lista já usada pro filtro de
   * clínica do admin, sem precisar de outra consulta. */
  const tivdcClinicId = useMemo(
    () => availableClinics.find((c) => c.tradeName === "TIVDC")?.id,
    [availableClinics]
  );
  /** Filtro de clínica da fila — só existe no scope admin, que vê todas juntas. "" = todas. */
  const [clinicFilter, setClinicFilter] = useState("");
  const [unassignedWaitMinutes, setUnassignedWaitMinutes] = useState<number | null>(null);
  const [unassignedCount, setUnassignedCount] = useState<number | null>(null);
  const [isLoadingContacts, setIsLoadingContacts] = useState(true);
  // N2: ticket médio (soma por coluna) e "+ Adicionar" numa etapa do CRM.
  const [clinicTicket, setClinicTicket] = useState<number | null>(null);
  const [addToStage, setAddToStage] = useState<FunnelStage | null>(null);
  useEffect(() => {
    if (scope === "clinic" && view === "crm") getClinicDefaultTicket().then(setClinicTicket).catch(() => {});
  }, [scope, view]);
  const [contactsLoadError, setContactsLoadError] = useState(false);
  // Conversa aberta por link direto que não pertence à aba atual (ver getChatContact).
  const [linkedContact, setLinkedContact] = useState<Contact | null>(null);
  // CRM: as finalizadas são ~1.600 conversas (~4 MB) — ficam em cache e só recarregam de tempos em
  // tempos, ao mudar a busca/clínica ou depois de finalizar/reabrir um card (ver crm-load.ts).
  const finalizedCacheRef = useRef<Contact[]>([]);
  const finalizedLoadedAtRef = useRef<number | null>(null);
  const finalizedKeyRef = useRef<string | null>(null);
  const forceFinalizedRef = useRef(false);
  // Finalizadas vêm paginadas: as mais recentes primeiro; "Carregar mais" aumenta o limite.
  const [finalizedLimit, setFinalizedLimit] = useState(FINALIZED_PAGE_SIZE);
  const [moreFinalized, setMoreFinalized] = useState(false);
  const [isLoadingMoreFinalized, setIsLoadingMoreFinalized] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [outboundFromDeviceStats, setOutboundFromDeviceStats] = useState<{
    total: number;
    byClinic: { clinicId: string; clinicName: string; count: number }[];
    unidentified: number;
  } | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshContacts = useCallback(async () => {
    const clinicIdArg = scope === "admin" && clinicFilter ? clinicFilter : undefined;

    // Contadores da fila (carga, sem dono, espera, pendentes, atribuições novas) numa
    // chamada só, disparada DEPOIS da lista: o Next.js executa server actions em fila, e
    // antes eram 5 chamadas na frente da lista e das mensagens. Ver getInboxStats.
    const loadStats = () => {
      (scope === "admin" ? getInboxStatsAdmin : getInboxStats)()
        .then((stats) => {
          setAttendantCapacity(stats.capacity);
          setUnassignedWaitMinutes(stats.unassignedWaitMinutes);
          setUnassignedCount(stats.unassignedCount);
          setPendingCount(stats.pendingCount);
          const pending = stats.unseenAssignments;
          for (const item of pending) {
            if (notifiedAssignmentIdsRef.current.has(item.conversationId)) continue;
            notifiedAssignmentIdsRef.current.add(item.conversationId);
            if (isFirstLoadRef.current) continue; // não notifica atribuições que já existiam antes de abrir a tela
            playNotificationSound();
            showDesktopNotification(`🔄 Você recebeu uma conversa: ${item.contactName}`, {
              body: "Transferida ou atribuída a você — clique pra abrir.",
              onClick: () => setSelectedContactId(item.conversationId),
            });
          }
          // Limpa da memória quem não está mais pendente (já foi vista, ex: aberta em outra aba)
          const stillPending = new Set(pending.map((p) => p.conversationId));
          for (const id of notifiedAssignmentIdsRef.current) {
            if (!stillPending.has(id)) notifiedAssignmentIdsRef.current.delete(id);
          }
        })
        .catch(() => {});
      // Só existe no admin — quantas respostas foram mandadas hoje direto pelo celular
      // conectado (fora do painel), ver getOutboundFromDeviceStatsAdmin.
      if (scope === "admin") {
        getOutboundFromDeviceStatsAdmin(clinicIdArg).then(setOutboundFromDeviceStats).catch(() => {});
      }
    };

    // D1: falha na carga não pode virar "0 pacientes" silencioso — antes uma exceção aqui
    // deixava o quadro do CRM zerado sem aviso nenhum.
    let result: Contact[];
    try {
      if (view === "crm") {
        const key = `${clinicIdArg ?? ""}|${searchQuery}|${finalizedLimit}`;
        const reloadFinalized = shouldRefreshFinalized({
          lastLoadedAt: finalizedLoadedAtRef.current,
          lastKey: finalizedKeyRef.current,
          key,
          force: forceFinalizedRef.current,
          now: Date.now(),
        });
        forceFinalizedRef.current = false;
        // As ativas (poucas) aparecem logo; as finalizadas chegam em segundo plano.
        const activePromise = actions.listChatContacts("todas", searchQuery || undefined, clinicIdArg);
        loadStats();
        const active = await activePromise;
        // Só depois das ativas: a consulta pesada não disputa conexão com a que o usuário está esperando.
        const finalizedPromise = reloadFinalized
          ? actions.listChatContacts("finalizadas", searchQuery || undefined, clinicIdArg, undefined, finalizedLimit)
          : null;
        const activeIds = new Set(active.map((c) => c.id));
        result = [...active, ...finalizedCacheRef.current.filter((c) => !activeIds.has(c.id))];
        finalizedPromise
          ?.then((list) => {
            finalizedCacheRef.current = list;
            setMoreFinalized(hasMoreFinalized(list.length, finalizedLimit));
            setIsLoadingMoreFinalized(false);
            finalizedLoadedAtRef.current = Date.now();
            finalizedKeyRef.current = key;
            setContacts((current) => {
              const ids = new Set(current.filter((c) => !c.isResolved).map((c) => c.id));
              return [...current.filter((c) => !c.isResolved), ...list.filter((c) => !ids.has(c.id))];
            });
          })
          .catch((error) => {
            console.error("Falha ao carregar finalizadas:", error);
            forceFinalizedRef.current = true; // tenta de novo na próxima atualização
            setIsLoadingMoreFinalized(false);
          });
      } else {
        const listPromise = actions.listChatContacts(
          filterTab,
          searchQuery || undefined,
          clinicIdArg,
          agentFilter || undefined,
          filterTab === "finalizadas" ? finalizedLimit : undefined
        );
        loadStats();
        result = await listPromise;
        if (filterTab === "finalizadas") setMoreFinalized(hasMoreFinalized(result.length, finalizedLimit));
        setIsLoadingMoreFinalized(false);
      }
    } catch (error) {
      // Saiu do Chat com a lista ainda carregando: não há tela para avisar (MARCACAO-6).
      if (!mountedRef.current) return;
      console.error("Falha ao carregar conversas:", error);
      // Sessão caiu (vencida, senha trocada, encerrada em outro aparelho)? Vai pro login
      // em vez de deixar a tela parada tentando de novo (MARCACAO-8).
      void checkSessionAfterError();
      setContactsLoadError(true);
      setIsLoadingContacts(false);
      setIsLoadingMoreFinalized(false);
      return;
    }
    setContactsLoadError(false);
    setIsLoadingContacts(false);
    setContacts(result);

    // Título da aba: só não lidas que são minhas ou sem responsável — as atribuídas a
    // outra atendente não são trabalho meu e inflavam o contador.
    const isUnassigned = (c: Contact) => !c.responsibleAgent || c.responsibleAgent.toLowerCase() === "não atribuído";
    const totalUnread = result.reduce(
      (sum, item) => (item.isAssignedToViewer || isUnassigned(item) ? sum + item.unreadCount : sum),
      0
    );
    updateTabTitleUnreadCount(totalUnread);

    // Silenciada suprime som/notificação desktop, não o badge de não lida acima
    // (ver Conversation.mutedUntil) — por isso esse total é separado do totalUnread.
    const notifiableUnread = result.reduce((sum, item) => (item.isMuted ? sum : sum + item.unreadCount), 0);

    if (!isFirstLoadRef.current && notifiableUnread > totalUnreadRef.current) {
      playNotificationSound();
      const unreadContact = result.find((c) => c.unreadCount > 0 && !c.isMuted);
      if (unreadContact) {
        showDesktopNotification(`💬 Nova mensagem de ${unreadContact.name}`, {
          body: unreadContact.lastMessage,
          onClick: () => setSelectedContactId(unreadContact.id),
        });
      }
    }
    totalUnreadRef.current = notifiableUnread;
    isFirstLoadRef.current = false;

    // Nunca troca sozinho a conversa aberta na tela — antes, qualquer refresh (o polling de
    // 5s, um broadcast do realtime, trocar de aba/busca) que não trouxesse mais a conversa
    // atual nesse recorte específico (ex: ela saiu de "Não Atribuídas" porque outro atendente
    // assumiu) fazia cair sozinho na primeira conversa da lista — trocando de paciente no meio
    // do atendimento sem a atendente clicar em nada. Só escolhe uma conversa automaticamente
    // quando não existe nenhuma selecionada ainda (primeiro carregamento).
    setSelectedContactId((current) => {
      if (current) return current;
      if (suppressAutoSelectRef.current) return null;
      return result[0]?.id ?? null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, filterTab, searchQuery, scope, view, clinicFilter, agentFilter, finalizedLimit]);

  const loadMoreFinalized = useCallback(() => {
    setIsLoadingMoreFinalized(true);
    setFinalizedLimit((current) => nextFinalizedLimit(current));
  }, []);

  useEffect(() => {
    requestNotificationPermission();
  }, []);

  useEffect(() => {
    refreshContacts();
  }, [refreshContacts]);

  // Trocar de aba (Minhas/Não Atribuídas/...) ou de filtro de clínica (admin) é uma
  // navegação EXPLÍCITA da atendente/admin — diferente do refresh de fundo (polling de
  // 5s, realtime) que a lógica de "nunca troca sozinho" em refreshContacts existe pra
  // ignorar. Sem isso, a conversa aberta ficava presa na tela vindo do cache
  // (contactCacheRef) mesmo depois de trocar pra um contexto totalmente diferente — ex:
  // mudar o filtro de "Santa Clara" pra "TIVDC" no admin e continuar vendo a conversa da
  // Santa Clara, ou uma atendente trocar de aba e ver informação de outra conversa.
  // Ignora a primeira renderização pra não descartar o "?c=" da URL (deep link).
  const isFirstFilterRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstFilterRenderRef.current) {
      isFirstFilterRenderRef.current = false;
      return;
    }
    // Trocar de aba/clínica é uma navegação nova — sempre quer mostrar a primeira
    // conversa do contexto novo, mesmo que um ESC anterior tivesse suprimido isso.
    suppressAutoSelectRef.current = false;
    setSelectedContactId(null);
  }, [filterTab, clinicFilter]);

  // ESC fecha a conversa aberta — mesmo "soltar a seleção" usado acima quando o
  // atendente troca de aba/clínica, só que agora por atalho de teclado. Causa raiz
  // confirmada via inspeção do bundle em produção: o Base UI (usado nos Dialogs do
  // projeto) registra seu próprio listener de ESC em WINDOW, fase de captura, e
  // chama stopPropagation quando algum elemento flutuante interno está "aberto" —
  // isso impedia o evento de sequer chegar em `document`, onde esse listener estava
  // antes. Registrando em WINDOW (checado antes de document na fase de captura) e
  // no mount do componente (antes de qualquer dialog abrir), o evento passa por
  // aqui primeiro.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      suppressAutoSelectRef.current = true;
      setSelectedContactId(null);
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  // Busca a foto de perfil do WhatsApp só pra contatos que ainda não têm.
  // Usa uma fila única (photoFetchQueueRef) processada por no máximo 1 loop
  // por vez (isDrainingPhotoQueueRef) — sem isso, cada ciclo de polling (a
  // cada 5s) enquanto o backfill inicial ainda está rodando começaria seu
  // próprio loop concorrente, multiplicando a taxa de chamadas na Evolution
  // API em vez de respeitar o intervalo entre elas. Marcar em
  // attemptedPhotoFetchRef acontece na hora que o contato entra na fila
  // (não quando é processado), pra um ciclo de polling seguinte nunca
  // enfileirar o mesmo contato de novo enquanto ele ainda está esperando a vez.
  useEffect(() => {
    const newlyPending = contacts.filter((c) => !c.avatar && !attemptedPhotoFetchRef.current.has(c.id));
    if (newlyPending.length === 0) return;

    for (const contact of newlyPending) {
      attemptedPhotoFetchRef.current.add(contact.id);
      photoFetchQueueRef.current.push(contact.id);
    }

    if (isDrainingPhotoQueueRef.current) return;
    isDrainingPhotoQueueRef.current = true;

    (async () => {
      while (photoFetchQueueRef.current.length > 0) {
        const contactId = photoFetchQueueRef.current.shift()!;
        try {
          const res = await fetch(`/api/chat/contact-photo?id=${encodeURIComponent(contactId)}&scope=${scope}`);
          const photoUrl = res.ok ? ((await res.json()) as { url: string | null }).url : null;
          if (photoUrl) {
            setContacts((prev) => prev.map((c) => (c.id === contactId ? { ...c, avatar: photoUrl } : c)));
          }
        } catch {
          // sem foto: mantém o fallback de iniciais
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      isDrainingPhotoQueueRef.current = false;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);

  const refreshQuickReplies = useCallback(async () => {
    const responses = await actions.listCannedResponses();
    setQuickReplies(responses.map((r) => ({ id: r.id, shortcut: r.shortcut, content: r.content })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions]);

  useEffect(() => {
    actions.listChatAgents().then(setAgents);
    refreshQuickReplies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions]);

  async function handleSaveQuickReply(shortcut: string, content: string) {
    await actions.createCannedResponse(shortcut, content);
    await refreshQuickReplies();
  }

  async function handleUpdateQuickReply(id: string, shortcut: string, content: string) {
    await actions.updateCannedResponse(id, shortcut, content);
    await refreshQuickReplies();
  }

  async function handleDeleteQuickReply(id: string) {
    await actions.deleteCannedResponse(id);
    await refreshQuickReplies();
  }

  useEffect(() => {
    // Reatribuição de clínica só faz sentido pra quem enxerga todas (admin) — a
    // clínica só vê a própria conversa, não teria pra onde transferir.
    if (scope === "admin") {
      listClinicsForReassignment().then(setAvailableClinics).catch(() => {});
    }
  }, [scope]);

  async function handleReassignClinic(clinicId: string) {
    if (!selectedContactId) return;
    try {
      await updateConversationClinicAdmin(selectedContactId, clinicId);
      toast.success("Clínica da conversa atualizada com sucesso!");
      await refreshContacts();
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível trocar a clínica."));
    }
  }

  /** scope=admin exige escolher a clínica (ele não está preso a uma só); scope=clinic
   * usa sempre a da sessão logada — por isso não dá pra passar isso por `actions`
   * genérico, as duas versões têm assinaturas diferentes. */
  const handleCheckContactPhone = useCallback(
    (phone: string, clinicId?: string) =>
      scope === "admin" ? (clinicId ? checkContactPhoneAdmin(phone, clinicId) : Promise.resolve(null)) : checkContactPhone(phone),
    [scope]
  );

  async function handleCreateContact(name: string, phone: string, clinicId?: string, extra?: NewContactExtra) {
    const conversationId =
      scope === "admin" ? await createContactAdmin(name, phone, clinicId ?? "", extra) : await createContact(name, phone, extra);
    await refreshContacts();
    selectContact(conversationId);
  }

  const refreshMessages = useCallback(async () => {
    if (!selectedContactId) {
      setMessages([]);
      setHasMoreMessages(false);
      return;
    }
    // Guarda o id no momento da chamada (fica congelado no closure) — comparado
    // de volta com selectedContactIdRef (sempre atual) depois do await, pra jogar
    // fora a resposta se a atendente já trocou de conversa nesse meio-tempo.
    // Bug real: trocar de conversa rápido (ou o polling de 30s/broadcast em voo
    // junto com a troca) podia fazer a resposta da conversa ANTERIOR chegar
    // depois e sobrescrever a tela com a conversa errada — parecia que a tela
    // "não atualizava" ao trocar de contato.
    const requestedContactId = selectedContactId;
    // As duas chamadas são independentes (mensagens vs. histórico de agendamentos
    // do contato) — rodar em paralelo evita pagar 2x a latência de rede/DB por ciclo.
    const [{ messages: result, hasMore }, history] = await Promise.all([
      actions.getChatMessages(requestedContactId),
      actions.getChatContactHistory(requestedContactId),
    ]);
    if (selectedContactIdRef.current !== requestedContactId) return;
    setIsLoadingMessages(false);
    setMessages((prev) => {
      // O polling só traz a página mais recente (MESSAGE_PAGE_SIZE mensagens) —
      // preserva quaisquer mensagens mais antigas já carregadas via "Carregar
      // mensagens anteriores" em vez de descartá-las a cada ciclo.
      const incomingIds = new Set(result.map((message) => message.id));
      const olderAlreadyLoaded = prev.filter((message) => !incomingIds.has(message.id) && !message.id.startsWith("temp-"));

      // O polling gera uma URL assinada NOVA a cada ciclo pro mesmo arquivo de
      // mídia (o conteúdo nunca muda depois de criado) — se a `src` do <audio>/
      // <img> troca no meio de uma reprodução, o navegador reinicia a mídia do
      // zero. Mantém a URL já carregada em vez de trocar por outra igualmente
      // válida a cada 5s.
      const prevById = new Map(prev.map((message) => [message.id, message]));
      const latestPage = result.map((message) => {
        const existing = prevById.get(message.id);
        return existing?.mediaUrl && message.mediaUrl
          ? { ...message, mediaUrl: existing.mediaUrl }
          : message;
      });
      return [...olderAlreadyLoaded, ...latestPage];
    });
    setHasMoreMessages(hasMore);
    setContacts((prev) =>
      prev.map((c) => (c.id === selectedContactId ? { ...c, consultationHistory: history } : c))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, selectedContactId]);

  // Limpa a conversa anterior antes de carregar a nova — sem isso, o merge de
  // "preserva mensagens antigas já carregadas" do refreshMessages acima juntaria
  // mensagens da conversa ANTERIOR com a nova, por um ciclo, ao trocar de contato.
  useEffect(() => {
    setMessages([]);
    setHasMoreMessages(false);
    setIsLoadingMessages(Boolean(selectedContactId));
  }, [selectedContactId]);

  useEffect(() => {
    refreshMessages();
  }, [refreshMessages]);

  async function handleLoadOlderMessages() {
    if (!selectedContactId || messages.length === 0 || isLoadingOlderMessages) return;
    const requestedContactId = selectedContactId;
    setIsLoadingOlderMessages(true);
    try {
      const oldestId = messages[0].id;
      const { messages: older, hasMore } = await actions.getOlderChatMessages(requestedContactId, oldestId);
      if (selectedContactIdRef.current !== requestedContactId) return;
      setMessages((prev) => [...older, ...prev]);
      setHasMoreMessages(hasMore);
    } finally {
      setIsLoadingOlderMessages(false);
    }
  }

  useInboxRealtime(() => Promise.all([refreshContacts(), refreshMessages()]), realtimeTopic);

  // `contacts` é substituído por inteiro a cada busca (escopada pela aba/busca atual) — sem
  // esse cache, a conversa aberta desaparecia da tela assim que a atendente trocava de aba
  // (ex: "Minhas") e a conversa que ela estava vendo pertencia só à outra aba ("Não
  // Atribuídas"), mesmo com selectedContactId preservado. A lista da esquerda continua
  // só com os contatos da aba atual — só o painel da conversa aberta usa esse fallback.
  contacts.forEach((c) => contactCacheRef.current.set(c.id, c));
  const selectedContact =
    contacts.find((c) => c.id === selectedContactId) ??
    (selectedContactId ? contactCacheRef.current.get(selectedContactId) ?? linkedContact : null);

  // Link direto (?c=) para uma conversa que não está na aba atual — de outra atendente,
  // finalizada ou arquivada: ela nunca vem na lista nem no cache, e a tela ficava vazia.
  // Busca só essa conversa depois que a lista carrega.
  const selectedKnown = !!selectedContactId && (contacts.some((c) => c.id === selectedContactId) || contactCacheRef.current.has(selectedContactId));
  useEffect(() => {
    if (!selectedContactId || isLoadingContacts || selectedKnown || linkedContact?.id === selectedContactId) return;
    let alive = true;
    actions
      .getChatContact(selectedContactId)
      .then((c) => {
        if (!alive) return;
        if (c) setLinkedContact(c);
        else toast.error("Não encontrei essa conversa.");
      })
      .catch(() => alive && toast.error("Não foi possível abrir essa conversa. Tente de novo."));
    return () => {
      alive = false;
    };
  }, [selectedContactId, isLoadingContacts, selectedKnown, linkedContact?.id, actions]);

  function selectContact(id: string) {
    suppressAutoSelectRef.current = false;
    setSelectedContactId(id);
    router.replace(`${basePath}/inbox?c=${id}`);

    const contact = contactCacheRef.current.get(id);
    if (contact?.hasUnseenAssignment) {
      notifiedAssignmentIdsRef.current.delete(id);
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, hasUnseenAssignment: false } : c)));
      actions.markAssignmentSeen(id).catch(() => {});
    }

    // Zera o badge de não lidas na hora (otimista) — sem isso o contador ficava
    // travado até o próximo refetch, mesmo com as mensagens já marcadas como lidas
    // no banco (markConversationRead existia mas nunca era chamado, bug real).
    if (contact && contact.unreadCount > 0) {
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)));
      actions.markConversationRead(id).catch(() => {});
    }
  }

  async function handleSendMessage(text: string, mode: "whatsapp" | "internal_note", replyToMessageId?: string) {
    if (!selectedContactId) return;

    const tempId = `temp-${Date.now()}`;
    const nowTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date());
    const quotedMessage = replyToMessageId ? messages.find((m) => m.id === replyToMessageId) : undefined;

    const optimisticMsg: Message = {
      id: tempId,
      sender: "agent",
      senderName: "Você",
      text,
      timestamp: nowTime,
      type: mode === "internal_note" ? "internal_note" : "text",
      quotedMessage: quotedMessage
        ? { id: quotedMessage.id, text: quotedMessage.text, sender: quotedMessage.sender, senderName: quotedMessage.senderName }
        : undefined,
    };

    // 0ms Latência: Renderiza o balão de mensagem e atualiza o card do contato instantaneamente
    setMessages((prev) => [...prev, optimisticMsg]);
    setContacts((prev) =>
      prev.map((c) =>
        c.id === selectedContactId ? { ...c, lastMessage: text, lastMessageTime: nowTime } : c
      )
    );

    // Responder conversa de colega passa a conversa pra mim (assignOnReply) — guarda o
    // dono anterior pra oferecer "Desfazer" (crítica do Chat 14/10/2026).
    const conversationId = selectedContactId;
    const takingFrom =
      mode === "whatsapp" && selectedContact?.assignedToOther ? selectedContact.responsibleAgent.split(" ")[0] : null;
    const ownersFn = scope === "admin" ? getConversationOwnersAdmin : getConversationOwners;
    const before = takingFrom ? await ownersFn([conversationId]).catch(() => []) : [];

    try {
      await actions.sendMessage(conversationId, text, mode === "internal_note", replyToMessageId);
      refreshMessages();
      refreshContacts();
      if (takingFrom && before.length > 0) {
        const restoreFn = scope === "admin" ? restoreConversationOwnersAdmin : restoreConversationOwners;
        toast.success(`A conversa passou de ${takingFrom} para você.`, {
          action: {
            label: "Desfazer",
            onClick: async () => {
              const r = await restoreFn(before).catch(() => ({ success: false }));
              if (r.success) toast.success(`A conversa voltou para ${takingFrom}.`);
              else toast.error("Não foi possível desfazer.");
              await refreshContacts();
            },
          },
        });
      }
    } catch (error) {
      toast.error(errorMessage(error, "Erro ao enviar mensagem."));
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    }
  }

  async function handleSendMedia(file: File, caption?: string) {
    if (!selectedContactId) return;

    const tempId = `temp-${Date.now()}`;
    const nowTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date());
    const isImage = file.type.startsWith("image/");
    // Preview local instantâneo (0ms) via blob do próprio arquivo — trocado
    // pela URL assinada de verdade assim que o upload/refreshMessages volta.
    const localPreviewUrl = URL.createObjectURL(file);

    const optimisticMsg: Message = {
      id: tempId,
      sender: "agent",
      senderName: "Você",
      timestamp: nowTime,
      type: "attachment",
      attachmentName: file.name,
      attachmentSize: formatFileSize(file.size),
      mediaUrl: localPreviewUrl,
      mimeType: file.type,
      ...(caption ? { text: caption } : {}),
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setContacts((prev) =>
      prev.map((c) =>
        c.id === selectedContactId
          ? { ...c, lastMessage: isImage ? "📷 Imagem" : "📄 Documento", lastMessageTime: nowTime }
          : c
      )
    );

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (caption) formData.append("caption", caption);
      await actions.sendMediaMessage(selectedContactId, formData);
      await refreshMessages();
      refreshContacts();
    } catch (error) {
      toast.error(errorMessage(error, "Erro ao enviar arquivo."));
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      URL.revokeObjectURL(localPreviewUrl);
    }
  }

  async function handleSendAudio(file: File, durationSeconds: number) {
    if (!selectedContactId) return;
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("duration", String(durationSeconds));
      await actions.sendAudioMessage(selectedContactId, formData);
      await refreshMessages();
      refreshContacts();
    } catch (error) {
      toast.error(errorMessage(error, "Erro ao enviar áudio."));
    }
  }

  async function handleReopenConversation() {
    if (!selectedContactId) return;
    const r = await sendReopenTemplate(selectedContactId).catch(() => ({ success: false as const, error: "Erro ao enviar." }));
    if (!r.success) {
      toast.error(r.error);
      return;
    }
    await refreshMessages();
    refreshContacts();
    toast.success("Mensagem de retomada enviada. Quando o paciente responder, a conversa volta ao normal.");
  }

  async function handleShareContact(target?: { name: string; phone: string }) {
    if (!selectedContactId) return;
    try {
      await actions.shareContact(selectedContactId, target);
      await refreshMessages();
      refreshContacts();
      toast.success(target ? `Contato de ${target.name} compartilhado!` : "Contato da clínica compartilhado!");
    } catch (error) {
      toast.error(errorMessage(error, "Erro ao compartilhar contato."));
    }
  }

  async function handleSearchContacts(query: string) {
    const results = await actions.listAllContacts(query);
    // Não sugere compartilhar o contato consigo mesmo (a conversa atual já é ele).
    return results
      .filter((c) => c.conversationId !== selectedContactId)
      .map((c) => ({ name: c.name, phone: c.phone }));
  }

  async function handleReact(messageId: string, emoji: string) {
    try {
      await actions.toggleReaction(messageId, emoji);
      await refreshMessages();
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível enviar a reação."));
    }
  }

  async function handleToggleStar(messageId: string) {
    await actions.toggleStarred(messageId);
    await refreshMessages();
  }

  async function handleForward(messageId: string, targetConversationId: string) {
    try {
      await actions.forwardMessage(messageId, targetConversationId);
      toast.success("Mensagem encaminhada!");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível encaminhar a mensagem."));
    }
  }

  async function handleSearchForwardTargets(query: string) {
    if (!selectedContactId) return [];
    return actions.listForwardTargets(selectedContactId, query);
  }

  async function handleAddTag(tag: string) {
    if (!selectedContact) return;
    await actions.updateConversationTags(selectedContact.id, [...selectedContact.tags, tag]);
    await refreshContacts();
  }

  async function handleRemoveTag(tag: string) {
    if (!selectedContact) return;
    await actions.updateConversationTags(selectedContact.id, selectedContact.tags.filter((t) => t !== tag));
    await refreshContacts();
  }

  async function handleUpdatePatient(data: UpdatePatientData) {
    if (!selectedContact) return { success: false as const, error: "Nenhuma conversa selecionada." };
    const result = await actions.updateContactInfo(selectedContact.id, data);
    // Sem await: o cadastro já salvou — recarregar a fila inteira não segura o "Salvar".
    if (result.success) void refreshContacts().catch(() => {});
    return result;
  }

  async function handleUpdateFunnelStage(stage: FunnelStage) {
    if (!selectedContactId) return;
    await actions.updateConversationFunnelStage(selectedContactId, stage);
    await refreshContacts();
  }

  async function handleMoveStage(contactId: string, stage: FunnelStage) {
    await actions.updateConversationFunnelStage(contactId, stage);
    await refreshContacts();
  }

  async function handleFinish(contactId: string, resolution?: { reason: string; notes?: string; sendClosing?: boolean }) {
    await actions.resolveConversation(contactId, resolution);
    forceFinalizedRef.current = true;
    await refreshContacts();
  }

  async function handleReopen(contactId: string) {
    await actions.reopenConversation(contactId);
    forceFinalizedRef.current = true;
    await refreshContacts();
  }

  async function handleFinishAttendance(resolutionData?: { reason: string; notes?: string; sendClosing?: boolean }) {
    if (!selectedContactId) return;
    await actions.resolveConversation(selectedContactId, resolutionData);
    toast.success("Atendimento finalizado com sucesso!");
    await refreshContacts();
  }

  const fetchDoctors = useCallback(async () => {
    if (scope === "admin") {
      if (!selectedContact?.clinicId) return [];
      return listClinicDoctorsForAppointmentAdmin(selectedContact.clinicId);
    }
    return listClinicDoctorsForAppointment();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, selectedContact?.clinicId]);

  const fetchProcedures = useCallback(
    async (convenioId?: string) => {
      if (scope === "admin") {
        if (!selectedContact?.clinicId) return [];
        return listClinicProceduresForAppointmentAdmin(selectedContact.clinicId, convenioId);
      }
      return listClinicProceduresForAppointment(convenioId);
    },
    [scope, selectedContact?.clinicId]
  );

  const fetchConvenios = useCallback(async () => {
    if (scope === "admin") {
      if (!selectedContact?.clinicId) return [];
      return listClinicConveniosForAppointmentAdmin(selectedContact.clinicId);
    }
    return listClinicConveniosForAppointment();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, selectedContact?.clinicId]);

  const fetchAgenda = useCallback(
    async (medicoId: number, date: string) => {
      if (scope === "admin") {
        if (!selectedContact?.clinicId) return [];
        return getClinicDoctorAgendaAdmin(selectedContact.clinicId, medicoId, date);
      }
      return getClinicDoctorAgenda(medicoId, date);
    },
    [scope, selectedContact?.clinicId]
  );

  const fetchPatients = useCallback(
    async (query: string) => {
      if (scope === "admin") {
        if (!selectedContact?.clinicId) return [];
        return listClinicPatientsForAppointmentAdmin(selectedContact.clinicId, query);
      }
      return listClinicPatientsForAppointment(query);
    },
    [scope, selectedContact?.clinicId]
  );

  async function handleScheduleConfirmed(data: {
    appointmentId: string;
    guideId?: string | null;
    specialty: string;
    doctor: string;
    date: string;
    time: string;
    price: string;
    doctorName?: string | null;
    rawTime?: string | null;
    arrivalOrder?: boolean;
    priceValue?: number | null;
    sendToPatient?: boolean;
    patientName?: string;
  }) {
    if (!selectedContactId) return;
    // Agendamentos gravados no sistema hospitalar da Santa Clara (via bridge) não têm
    // guia/QR Code no Postgres do Conecta Saúde — não faz sentido mandar esse link.
    const isBridgeAppointment = data.appointmentId.startsWith("bridge:");
    // Ponte: o paciente recebe a confirmação formatada (Etapa 2.4, src/lib/booking-confirmation.ts).
    // Catálogo: createAppointment já mandou a própria confirmação com a guia.
    let sentToPatient = false;
    if (isBridgeAppointment && scope !== "admin" && data.sendToPatient !== false) {
      try {
        const result = await sendBookingConfirmation(selectedContactId, {
          patientName: data.patientName || selectedContact?.name || "",
          procedure: data.specialty,
          doctorName: data.doctorName,
          date: data.date,
          time: data.rawTime,
          arrivalOrder: data.arrivalOrder,
          price: data.priceValue,
        });
        sentToPatient = result.ok;
        if (!result.ok) toast.error(`Agendado, mas a confirmação não saiu: ${result.error}`);
      } catch (error) {
        toast.error(`Agendado, mas a confirmação não saiu: ${errorMessage(error, "tente de novo pelo Chat.")}`);
      }
    }
    if (!sentToPatient) {
      const guideLine = isBridgeAppointment || !data.guideId
        ? ""
        : `\n\n📎 Guia com QR Code enviada ao paciente pelo WhatsApp: ${window.location.origin}/comprovante/${data.guideId}`;
      const doctor = data.doctorName || data.doctor;
      await actions.sendMessage(
        selectedContactId,
        `✅ Agendado (nota interna)\n${data.specialty}${doctor ? ` — ${doctor}` : ""}\nData: ${data.date.split("-").reverse().join("/")} às ${data.time}${data.priceValue ? `\nValor: ${data.price}` : ""}${guideLine}`,
        true
      );
    }
    await handleUpdateFunnelStage("agendado");
    await refreshMessages();
  }

  async function handleClaimConversation() {
    if (!selectedContactId) return;
    const claimFn = scope === "admin" ? claimConversationAdmin : claimConversation;
    const result = await claimFn(selectedContactId);
    if (!result.success) {
      toast.error(result.message || "Não foi possível assumir a conversa.");
    } else {
      toastClaimed(selectedContactId);
      await refreshContacts();
      await refreshMessages();
    }
  }

  /** Desfazer (crítica #4): assumir só funciona em conversa sem responsável, então
   * desfazer = voltar pra "sem responsável". */
  function toastClaimed(claimedId: string) {
    const restoreFn = scope === "admin" ? restoreConversationOwnersAdmin : restoreConversationOwners;
    toast.success("Atendimento assumido por você.", {
      duration: 8000,
      action: {
        label: "Desfazer",
        onClick: async () => {
          const r = await restoreFn([{ id: claimedId, assignedUserId: null }]).catch(() => ({ success: false }));
          if (r.success) toast.success("Desfeito: a conversa voltou para Sem dono.");
          else toast.error("Não foi possível desfazer.");
          await refreshContacts();
        },
      },
    });
  }

  /** Devolve o id da conversa assumida (a tela abre ela) ou null se não havia nenhuma. */
  async function handleClaimNext(): Promise<string | null> {
    const result = await claimNextUnassigned().catch(() => ({ success: false as const, message: "Não foi possível pegar a próxima conversa. Tente de novo." }));
    if (result.success) toastClaimed(result.conversationId);
    else toast.info(result.message);
    await refreshContacts();
    return result.success ? result.conversationId : null;
  }

  /** "Assumir Conversa" — reatribui à força mesmo se já tiver dono (ver banner "Esta
   * conversa está com X" no header do chat). Só existe no scope clínica: recepção
   * ajudando colega, não faz sentido no painel admin. */
  async function handleTakeOverConversation() {
    if (!selectedContactId || scope !== "clinic") return;
    const result = await takeOverConversation(selectedContactId);
    if (!result.success) {
      toast.error(result.message || "Não foi possível assumir a conversa.");
    } else {
      toast.success("Conversa assumida por você.");
      await refreshContacts();
      await refreshMessages();
    }
  }

  async function handleReactivateAi() {
    if (!selectedContactId) return { success: false as const, message: "Nenhuma conversa selecionada." };
    const reactivateFn = scope === "admin" ? reactivateAiForConversationAdmin : reactivateAiForConversation;
    const result = await reactivateFn(selectedContactId);
    if (result.success) {
      await refreshContacts();
      await refreshMessages();
    }
    return result;
  }

  async function handleUndoReactivateAi(conversationId: string) {
    const undoFn = scope === "admin" ? undoReactivateAiForConversationAdmin : undoReactivateAiForConversation;
    const result = await undoFn(conversationId);
    if (!result.success) toast.error(result.message || "Não foi possível desfazer.");
    else toast.success("Desfeito: o atendimento continua com a equipe.");
    await refreshContacts();
    if (selectedContactIdRef.current === conversationId) await refreshMessages();
  }

  async function handleMarkUnread() {
    if (!selectedContactId) return;
    await actions.markConversationUnread(selectedContactId);
    await refreshContacts();
  }

  async function handleTogglePin(contactId: string, pinned: boolean) {
    await actions.togglePinConversation(contactId, pinned);
    await refreshContacts();
  }

  async function handleChangeAcquisition(contactId: string, channel: string | null) {
    await updateConversationAcquisition(contactId, channel);
    await refreshContacts();
  }

  async function handleMuteConversation(contactId: string, until: Date | null) {
    await actions.muteConversation(contactId, until);
    await refreshContacts();
  }

  async function handleArchiveConversation(contactId: string, archived: boolean) {
    await actions.archiveConversation(contactId, archived);
    await refreshContacts();
    toast.success(archived ? "Conversa arquivada." : "Conversa desarquivada.");
  }

  async function handleRetryMessage(messageId: string) {
    const result = await actions.resendMessage(messageId);
    if (!result.success) {
      toast.error(result.error || "Não foi possível reenviar a mensagem.");
      return;
    }
    toast.success("Mensagem reenviada!");
    await refreshMessages();
  }

  async function handleEditMessage(messageId: string, newText: string) {
    const result = await actions.editMessage(messageId, newText);
    if (!result.success) {
      toast.error(result.error || "Não foi possível editar a mensagem.");
      return result;
    }
    await refreshMessages();
    return result;
  }

  async function handleDeleteMessage(messageId: string) {
    const result = await actions.deleteMessage(messageId);
    if (!result.success) {
      toast.error(result.error || "Não foi possível apagar a mensagem.");
      return;
    }
    toast.success("Mensagem apagada para todos.");
    await refreshMessages();
  }

  async function handleTranscribeAudio(messageId: string) {
    return actions.transcribeMessageAudio(messageId);
  }

  async function handleExtractInvoiceData(messageId: string) {
    return actions.extractMessageInvoiceData(messageId);
  }

  async function handleProcessDocument(messageId: string) {
    return actions.processMessageDocument(messageId);
  }

  async function handleBulkAssign(conversationIds: string[], agentId: string) {
    const transferFn = scope === "admin" ? transferConversationAdmin : transferConversation;
    const ownersFn = scope === "admin" ? getConversationOwnersAdmin : getConversationOwners;
    const restoreFn = scope === "admin" ? restoreConversationOwnersAdmin : restoreConversationOwners;
    // Guarda quem era o responsável antes — o aviso tem "Desfazer" (crítica #3).
    const before = await ownersFn(conversationIds).catch(() => []);
    const moved: { id: string; assignedUserId: string | null }[] = [];
    for (const id of conversationIds) {
      const result = await transferFn(id, agentId).catch(() => ({ success: false }));
      if (result.success) {
        const prev = before.find((o) => o.id === id);
        if (prev) moved.push(prev);
      }
    }
    const ok = moved.length;
    const agentName = agents.find((a) => a.id === agentId)?.name ?? "atendente";
    const undo =
      ok > 0
        ? {
            label: "Desfazer",
            onClick: async () => {
              const r = await restoreFn(moved).catch(() => ({ success: false }));
              if (r.success) toast.success("Desfeito: as conversas voltaram para quem estava antes.");
              else toast.error("Não foi possível desfazer.");
              await refreshContacts();
            },
          }
        : undefined;
    if (ok === conversationIds.length) toast.success(`${ok} conversa(s) atribuída(s) a ${agentName}.`, { duration: 8000, action: undo });
    else toast.error(`${ok} de ${conversationIds.length} atribuídas — algumas falharam (ex: limite de conversas da atendente).`, { duration: 8000, action: undo });
    await refreshContacts();
  }

  async function handleTransferAgent(agentId: string) {
    if (!selectedContactId) return;
    const transferFn = scope === "admin" ? transferConversationAdmin : transferConversation;
    const result = await transferFn(selectedContactId, agentId);
    if (!result.success) {
      toast.error((result as { success: boolean; message?: string }).message || "Não foi possível transferir.");
    } else {
      toast.success("Conversa transferida com sucesso!");
      await refreshContacts();
      await refreshMessages();
    }
  }

  // P6: herda a altura do <main> do layout (que já desconta a barra do mobile) — o
  // calc(100vh-3.5rem) antigo descontava 56px também no desktop e sobrava uma faixa.
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {view === "inbox" ? (
        <InboxLayout
          contacts={contacts}
          hasMoreFinalized={filterTab === "finalizadas" && moreFinalized}
          isLoadingMoreFinalized={isLoadingMoreFinalized}
          onLoadMoreFinalized={loadMoreFinalized}
          agents={agents}
          messages={messages}
          isLoadingContacts={isLoadingContacts}
          isLoadingMessages={isLoadingMessages}
          hasMoreMessages={hasMoreMessages}
          isLoadingOlderMessages={isLoadingOlderMessages}
          onLoadOlderMessages={handleLoadOlderMessages}
          attendantCapacity={attendantCapacity}
          whatsappDown={channelStatus === "down"}
          officialWhatsapp={officialWhatsapp}
          onReopenConversation={scope === "admin" ? undefined : handleReopenConversation}
          unassignedWaitMinutes={unassignedWaitMinutes}
          unassignedCount={unassignedCount}
          pendingCount={pendingCount}
          selectedContactId={selectedContactId}
          selectedContact={selectedContact}
          onSelectContact={selectContact}
          filterTab={filterTab}
          onFilterTabChange={(tab) => {
            setFilterTab(tab);
            // "Minhas"/"Não Atribuídas" não combinam com o filtro por atendente (já sou
            // eu / não tem dono nenhum) — zera pra não deixar um filtro escondido e
            // confuso quando a atendente voltar pra "Todas".
            if (tab === "minhas" || tab === "nao_atribuidas") setAgentFilter("");
          }}
          agentFilter={agentFilter}
          onAgentFilterChange={scope === "clinic" ? setAgentFilter : undefined}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          quickReplies={quickReplies}
          onSaveQuickReply={handleSaveQuickReply}
          onUpdateQuickReply={handleUpdateQuickReply}
          onDeleteQuickReply={handleDeleteQuickReply}
          onSendMessage={handleSendMessage}
          onSendMedia={handleSendMedia}
          onSendAudio={handleSendAudio}
          onShareContact={handleShareContact}
          onSearchContacts={handleSearchContacts}
          onReact={handleReact}
          onToggleStar={handleToggleStar}
          onForward={handleForward}
          onSearchForwardTargets={handleSearchForwardTargets}
          onAddTag={handleAddTag}
          onRemoveTag={handleRemoveTag}
          onUpdatePatient={handleUpdatePatient}
          onUpdateFunnelStage={handleUpdateFunnelStage}
          onClaimConversation={handleClaimConversation}
          onClaimNext={scope === "clinic" ? handleClaimNext : undefined}
          onBulkAssign={handleBulkAssign}
          onTakeOverConversation={scope === "clinic" ? handleTakeOverConversation : undefined}
          onLoadContactMedia={actions.listContactMedia}
          onReactivateAi={handleReactivateAi}
          onUndoReactivateAi={handleUndoReactivateAi}
          onMarkUnread={handleMarkUnread}
          onTogglePin={handleTogglePin}
          onMuteConversation={handleMuteConversation}
          onArchiveConversation={handleArchiveConversation}
          onRetryMessage={handleRetryMessage}
          onEditMessage={handleEditMessage}
          onDeleteMessage={handleDeleteMessage}
          onTranscribeAudio={handleTranscribeAudio}
          onExtractInvoiceData={handleExtractInvoiceData}
          onProcessDocument={handleProcessDocument}
          onTransferAgent={handleTransferAgent}
          availableClinics={scope === "admin" ? availableClinics : undefined}
          onReassignClinic={scope === "admin" ? handleReassignClinic : undefined}
          onChangeAcquisition={scope === "admin" ? undefined : handleChangeAcquisition}
          patientPageHref={scope === "admin" ? undefined : (id) => `${basePath}/pacientes/${id}`}
          clinicFilter={scope === "admin" ? clinicFilter : undefined}
          onClinicFilterChange={scope === "admin" ? setClinicFilter : undefined}
          outboundFromDeviceStats={scope === "admin" ? outboundFromDeviceStats : undefined}
          onCreateContact={handleCreateContact}
          onCheckContactPhone={handleCheckContactPhone}
          onFinishAttendance={handleFinishAttendance}
          fetchProcedures={fetchProcedures}
          fetchDoctors={fetchDoctors}
          fetchConvenios={fetchConvenios}
          fetchAgenda={fetchAgenda}
          fetchPatients={fetchPatients}
          onScheduleConfirmed={handleScheduleConfirmed}
          onSuggestIaReply={async (quotedMessageContent) => {
            if (!selectedContactId) return "";
            return actions.suggestIaReply(selectedContactId, quotedMessageContent);
          }}
          onGenerateCopilotSuggestions={async () => {
            if (!selectedContactId) return [];
            return actions.getReplySuggestions(selectedContactId);
          }}
          onOpenGlpiTicket={
            scope === "admin" && tivdcClinicId && selectedContact?.clinicId === tivdcClinicId
              ? () => openGlpiTicketAdmin(selectedContactId!)
              : undefined
          }
          onListGlpiEntities={
            scope === "admin" && tivdcClinicId && selectedContact?.clinicId === tivdcClinicId
              ? () => listGlpiEntitiesAdmin()
              : undefined
          }
          onUpdateContactGlpiEntity={
            scope === "admin" && tivdcClinicId && selectedContact?.clinicId === tivdcClinicId
              ? (glpiEntityId) => updateContactGlpiEntity(selectedContact!.id, glpiEntityId)
              : undefined
          }
        />
      ) : (
        <CRMKanban
          contacts={contacts}
          hasMoreFinalized={moreFinalized}
          isLoadingMoreFinalized={isLoadingMoreFinalized}
          onLoadMoreFinalized={loadMoreFinalized}
          isLoading={isLoadingContacts}
          ticket={clinicTicket}
          onAssign={async (contactId, agentId) => {
            const transferFn = scope === "admin" ? transferConversationAdmin : transferConversation;
            const result = await transferFn(contactId, agentId);
            if (!result.success) toast.error((result as { message?: string }).message || "Não foi possível atribuir.");
            else toast.success("Conversa atribuída.");
            await refreshContacts();
          }}
          profileHref={scope === "admin" ? undefined : (id) => `${basePath}/pacientes/${id}`}
          onAddToStage={(stage) => setAddToStage(stage)}
          topSlot={
            scope === "admin" ? undefined : (
              <BudgetFollowupPanel onOpenChat={(id) => router.push(`${basePath}/inbox?c=${id}`)} />
            )
          }
          loadError={contactsLoadError}
          onRetry={() => {
            setIsLoadingContacts(true);
            refreshContacts();
          }}
          agents={agents}
          onMoveStage={handleMoveStage}
          onFinish={handleFinish}
          onReopen={handleReopen}
          onOpenContactChat={(id) => {
            router.push(`${basePath}/inbox?c=${id}`);
          }}
        />
      )}
      {view === "crm" && (
        <NewContactDialog
          open={addToStage !== null}
          onOpenChange={(open) => !open && setAddToStage(null)}
          clinics={scope === "admin" && availableClinics.length > 0 ? availableClinics : undefined}
          onCheckPhone={handleCheckContactPhone}
          onCreate={async (input) => {
            const conversationId =
              scope === "admin"
                ? await createContactAdmin(input.name, input.phone, input.clinicId ?? "", input.extra)
                : await createContact(input.name, input.phone, input.extra);
            if (addToStage && addToStage !== "novos") await actions.updateConversationFunnelStage(conversationId, addToStage);
            toast.success("Contato cadastrado no CRM.");
            await refreshContacts();
          }}
          onOpenExisting={async (existing, input) => {
            const conversationId =
              existing.conversationId ??
              (scope === "admin"
                ? await createContactAdmin(existing.name, input.phone, input.clinicId ?? "")
                : await createContact(existing.name, input.phone));
            router.push(`${basePath}/inbox?c=${conversationId}`);
          }}
        />
      )}
    </div>
  );
}
