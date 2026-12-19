"use client";

import { ImageEditorDialog, isEditableImage } from './image-editor-dialog';
import { NON_PATIENT_TAG } from "@/lib/conversation-tags";
import { formatPhone } from "@/lib/format";
import { ACQUISITION_CHANNELS } from "@/lib/acquisition";
import { CANNED_VARIABLES, fillCannedVariables } from "@/lib/canned-variables";
import { customLossReasonLabel } from "@/lib/loss-reasons";
import { listLossReasons } from "@/actions/loss-reasons";
import { getClosingMessageSetting } from "@/actions/closing-message";
import { PatientSuggestionBanner } from "./patient-suggestion-banner";
import { AcquisitionBadge } from "@/components/chat/acquisition-badge";
import { InstagramGlyph } from "@/components/chat/instagram-glyph";
import { messagingWindowState } from "@/lib/messaging-window";
import { whatsappWindowOpen } from "@/lib/reopen-template";
import { displayName } from "@/lib/contact-display";
import { useRouter } from "next/navigation";
import { NewContactDialog } from "@/components/chat/new-contact-dialog";
import type { NewContactExtra } from "@/lib/new-contact-extra";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Contact,
  Message,
  Department,
  InboxFilter,
  FunnelStage,
  Agent,
  UpdatePatientData,
} from '@/types/chat-crm';
import { MessageBubble } from './message-bubble';
import { ScheduleModal } from './schedule-modal';
import { AvatarBadge } from './avatar-badge';
import { PatientRecordSheet, type MediaItem } from './patient-record-sheet';
import { compareQueue, queueGroup, QUEUE_GROUP_LABEL, STALE_WAIT_MINUTES, type QueueGroup } from "@/lib/queue-order";
import { tagClasses, renderConsultationRow, PRESET_TAGS } from './patient-record-shared';
import { FeedbackWidget } from '@/components/feedback-widget';
import type { PlainClinicProcedureItem } from '@/lib/serialize';
import type { InvoiceData } from '@/lib/chat-messages';
import type { DocumentReviewData } from '@/lib/documents/document-validator';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { useClickOutside } from '@/hooks/use-click-outside';
import { toast } from "sonner";
import { ListTodo,
  Search,
  Send,
  Lock,
  ChevronLeft,
  ChevronDown,
  UserPlus,
  CheckCircle2,
  Calendar,
  Tag,
  Filter,
  Plus,
  X,
  Phone,
  Sparkles,
  MessageSquare,
  Zap,
  MoreVertical,
  Edit2,
  Copy,
  Archive,
  Check,
  Paperclip,
  Loader2,
  User,
  Clock,
  SlidersHorizontal,
  AlertTriangle,
  Trash2,
  Smartphone,
  MessageSquarePlus,
  ChevronsUpDown,
  Bot,
  Smile,
  IdCard,
  Mic,
  Star,
  Pin,
  BellOff,
  CalendarClock,
  PanelRightOpen,
  PanelRightClose,
} from 'lucide-react';

const MAX_MEDIA_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB — mesmo limite validado no servidor

/** Conjunto curado (não é seletor completo de unicode) — cobre o uso comum de
 * atendimento clínico por WhatsApp sem precisar de biblioteca externa de emoji. */
const COMPOSER_EMOJIS = [
  '😊', '🙂', '😀', '😉', '👍', '🙏', '❤️', '🎉',
  '😢', '😅', '👋', '✅', '❌', '⏰', '📅', '💊',
  '🩺', '📍', '📞', '📎', '🤒', '😴', '💉', '🚑',
];

/** Prioridade da fila (menor primeiro) — só urgência e "sem dono" furam a ordem
 * cronológica normal; humano/IA/aguardando paciente ficam no mesmo nível, mantendo a
 * ordem por `lastMessageAt` que já vem do banco (sort é estável). */
/** A partir de quantos minutos parado em "Não Atribuídas" a aba pisca pra alertar o atendente. */
const UNASSIGNED_ALERT_THRESHOLD_MINUTES = 10;

/** Motivos de finalização (mesmos ids de REASON_LABELS em actions/inbox.ts). */
const FINISH_REASONS: { id: string; label: string; negative?: boolean }[] = [
  { id: 'DUVIDA_ESCLARECIDA', label: 'Dúvida esclarecida' },
  { id: 'AGENDAMENTO_CONCLUIDO', label: 'Agendou' },
  { id: 'CONFIRMACAO_AGENDA', label: 'Confirmou a consulta' },
  { id: 'AGENDAMENTO_REMARCADO', label: 'Remarcou' },
  { id: 'ORCAMENTO_ENVIADO', label: 'Orçamento enviado' },
  { id: 'SEM_RESPOSTA', label: 'Paciente não respondeu', negative: true },
  { id: 'AGENDAMENTO_CANCELADO', label: 'Cancelou a consulta', negative: true },
  { id: 'CANCELAMENTO', label: 'Desistiu', negative: true },
  { id: 'ENCAMINHADO', label: 'Encaminhado a outro setor', negative: true },
  // Conversa que não é de paciente (médico, equipe da clínica, fornecedor) — fica fora
  // dos números de atendimento/conversão do relatório.
  { id: 'ADMINISTRATIVO', label: 'Administrativo — médico ou equipe da clínica' },
  { id: 'PERDA_PRECO', label: 'Não fechou — preço', negative: true },
  { id: 'PERDA_CONVENIO', label: 'Não fechou — convênio', negative: true },
  { id: 'PERDA_HORARIO', label: 'Não fechou — horário', negative: true },
];

const CRM_PANEL_STORAGE_KEY = 'inbox-crm-panel';
const AUTO_ADVANCE_STORAGE_KEY = 'inbox-auto-advance';

/** Todas as abas possíveis da fila — o atendente escolhe quais ficam visíveis (persiste no navegador). */
const ALL_INBOX_TABS: { id: InboxFilter; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'pendentes', label: 'Pendentes' },
  { id: 'minhas', label: 'Minhas' },
  { id: 'nao_atribuidas', label: 'Sem dono' },
  { id: 'finalizadas', label: 'Finalizadas' },
  { id: 'arquivadas', label: 'Arquivadas' },
];
const INBOX_VISIBLE_TABS_STORAGE_KEY = 'inbox-visible-tabs';
// Crítica 14/10/2026: só 3 abas por padrão (as outras continuam a um clique em "Abas").
const DEFAULT_VISIBLE_TAB_IDS: InboxFilter[] = ['minhas', 'nao_atribuidas', 'todas'];

const FUNNEL_STEPS: { id: FunnelStage; label: string }[] = [
  { id: 'novos', label: 'Novo' },
  { id: 'triagem', label: 'Em Atendimento' },
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'agendado', label: 'Agendado' },
];

/** Seleção única: cada etapa é só "atual" ou "neutra" — nada de estado
 * "concluída" com check verde também, que fazia várias etapas parecerem
 * ativas ao mesmo tempo e confundia qual era a de verdade. */


/** "Não atribuída" ou o primeiro nome do responsável — card da fila (P4). */
function ownerLabel(c: Contact): string {
  const agent = c.responsibleAgent?.trim();
  if (!agent || agent.toLowerCase() === 'não atribuído') return 'Sem dono';
  return agent.split(' ')[0];
}

interface InboxLayoutProps {
  contacts: Contact[];
  agents: Agent[];
  messages: Message[];
  hasMoreMessages?: boolean;
  isLoadingOlderMessages?: boolean;
  /** Primeira carga da fila — sem isso a lista mostrava "Nenhuma conversa" enquanto buscava. */
  isLoadingContacts?: boolean;
  /** Primeira carga das mensagens da conversa aberta. */
  isLoadingMessages?: boolean;
  /** Aba "Finalizadas" vem paginada: há mais no servidor além das carregadas. */
  hasMoreFinalized?: boolean;
  isLoadingMoreFinalized?: boolean;
  onLoadMoreFinalized?: () => void;
  onLoadOlderMessages?: () => void;
  attendantCapacity?: { awaiting: number; level: "ok" | "busy" | "high" } | null;
  /** WhatsApp da clínica desconectado (instância Evolution "close") — faixa no topo e
   * envio por WhatsApp bloqueado com explicação. */
  whatsappDown?: boolean;
  /** Clínica na API oficial do WhatsApp: texto livre só até 24 h da última mensagem do
   * paciente — fora disso trava o envio e oferece "Retomar conversa" (modelo aprovado). */
  officialWhatsapp?: boolean;
  onReopenConversation?: () => Promise<void>;
  /** Minutos desde a última mensagem da conversa mais antiga em "Não Atribuídas" — pisca a
   * aba quando passa do limiar, mesmo se o atendente estiver vendo outra aba no momento. */
  unassignedWaitMinutes?: number | null;
  /** Quantas conversas ativas estão sem responsável — contador da aba "Não Atribuídas". */
  unassignedCount?: number | null;
  /** Contador ambiente da aba "Pendentes" — conversas ativas com última mensagem do
   * paciente ainda sem resposta (ver getPendingCount em actions/inbox.ts). Busca
   * independente da aba selecionada, mesmo padrão de unassignedWaitMinutes. */
  pendingCount?: number;
  /** Só existe no admin — quantas respostas foram mandadas hoje direto pelo celular
   * conectado (fora do painel), pra flagrar atendente que não está usando o painel. */
  outboundFromDeviceStats?: {
    total: number;
    byClinic: { clinicId: string; clinicName: string; count: number }[];
    unidentified: number;
  } | null;
  selectedContactId: string | null;
  /** Objeto completo do contato selecionado, já resolvido pelo pai (com fallback pra um
   * cache quando o contato não está no recorte atual de `contacts` — ver contactCacheRef
   * em chat-crm-app.tsx). Não recalcular aqui via contacts.find, senão a conversa aberta
   * some da tela ao trocar de aba/busca sem esse contato no resultado mais recente. */
  selectedContact: Contact | null;
  onSelectContact: (id: string) => void;
  filterTab: InboxFilter;
  onFilterTabChange: (tab: InboxFilter) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  quickReplies: { id: string; shortcut: string; content: string }[];
  onSaveQuickReply?: (shortcut: string, content: string) => Promise<void>;
  onUpdateQuickReply?: (id: string, shortcut: string, content: string) => Promise<void>;
  onDeleteQuickReply?: (id: string) => Promise<void>;
  onSendMessage: (text: string, mode: 'whatsapp' | 'internal_note', replyToMessageId?: string) => Promise<void> | void;
  onSendMedia: (file: File, caption?: string) => Promise<void> | void;
  /** Grava um áudio no navegador e envia como voice-note nativo do WhatsApp. */
  onSendAudio?: (file: File, durationSeconds: number) => Promise<void> | void;
  /** Compartilha um cartão de contato (vCard) com o paciente — sem `target`, compartilha
   * o contato da própria clínica; com `target`, compartilha o contato escolhido na lista. */
  onShareContact?: (target?: { name: string; phone: string }) => Promise<void> | void;
  /** Busca contatos (de qualquer conversa já existente) pra popular o picker de
   * "Compartilhar contato" — reaproveita a mesma lista da página /contatos. */
  onSearchContacts?: (query: string) => Promise<{ name: string; phone: string }[]>;
  /** Reage (ou remove a reação) numa mensagem — sincroniza de verdade com o WhatsApp. */
  onReact?: (messageId: string, emoji: string) => Promise<void> | void;
  /** Marca/desmarca uma mensagem como favorita — só organização interna do CRM. */
  onToggleStar?: (messageId: string) => Promise<void> | void;
  /** Reencaminha uma mensagem pra outra conversa da mesma clínica (sem selo nativo). */
  onForward?: (messageId: string, targetConversationId: string) => Promise<void> | void;
  /** Busca conversas-destino pra encaminhar — mesma clínica da conversa atual, exclui ela mesma. */
  onSearchForwardTargets?: (query: string) => Promise<{ conversationId: string; name: string; phone: string }[]>;
  onAddTag: (tag: string) => Promise<void> | void;
  onRemoveTag: (tag: string) => Promise<void> | void;
  onUpdatePatient: (
    data: UpdatePatientData
  ) => Promise<{ success: boolean; error?: string } | void> | { success: boolean; error?: string } | void;
  onUpdateFunnelStage: (stage: FunnelStage) => Promise<void> | void;
  onClaimConversation?: () => Promise<void> | void;
  /** "Pegar próximo sem dono" (listas vazias) — assume a primeira da fila e devolve o id. Só na clínica. */
  onClaimNext?: () => Promise<string | null>;
  /** Atribui várias conversas da fila de uma vez (seleção múltipla). */
  onBulkAssign?: (conversationIds: string[], agentId: string) => Promise<void> | void;
  /** "Assumir Conversa" — reatribui à força pra mim mesmo se a conversa já tiver dono
   * (diferente de onClaimConversation, que só funciona em conversa sem dono). Mostrado
   * no banner "Esta conversa está com X" quando selectedContact.assignedToOther. */
  onTakeOverConversation?: () => Promise<void> | void;
  /** Galeria de "Documentos & Exames" da ficha do paciente — ver listContactMedia em
   * actions/inbox.ts. Repassado direto pro <PatientRecordSheet>. */
  onLoadContactMedia?: (conversationId: string) => Promise<MediaItem[]>;
  /** Seletor "Filtrar por Atendente" da fila — "" = todos. Só faz sentido nas abas
   * "todas"/"finalizadas"/"arquivadas" (o componente decide quando mostrar). */
  agentFilter?: string;
  onAgentFilterChange?: (agentId: string) => void;
  /** "Devolver pra IA" — reativa aiEnabled numa conversa que um humano assumiu (ver
   * reactivateAiForConversation em actions/inbox.ts). Só mostrado quando a conversa
   * está com queueState "HUMANO_ATENDENDO". */
  onReactivateAi?: () => Promise<{ success: boolean; message?: string }>;
  onUndoReactivateAi?: (conversationId: string) => Promise<void> | void;
  onMarkUnread?: () => Promise<void> | void;
  /** Menu de "mais opções" no card da fila (ver ContactListItem) — recebem o id da
   * conversa porque agem sobre qualquer card da lista, não só a selecionada. */
  onTogglePin?: (contactId: string, pinned: boolean) => Promise<void> | void;
  onMuteConversation?: (contactId: string, until: Date | null) => Promise<void> | void;
  onArchiveConversation?: (contactId: string, archived: boolean) => Promise<void> | void;
  onRetryMessage?: (messageId: string) => Promise<void> | void;
  onEditMessage?: (messageId: string, newText: string) => Promise<{ success: boolean; error?: string }>;
  onDeleteMessage?: (messageId: string) => Promise<void> | void;
  /** Transcreve um áudio recebido sob demanda (botão no balão) — ver transcribeMessageAudio em actions/inbox.ts. */
  onTranscribeAudio?: (messageId: string) => Promise<{ success: boolean; transcription?: string; error?: string }>;
  /** Extrai dados de nota fiscal sob demanda (botão no balão) — ver extractMessageInvoiceData em actions/inbox.ts. */
  onExtractInvoiceData?: (messageId: string) => Promise<{ success: boolean; data?: InvoiceData; error?: string }>;
  /** Analisa um documento médico anexado sob demanda (botão no balão) — ver processMessageDocument em actions/inbox.ts. */
  onProcessDocument?: (messageId: string) => Promise<{ success: boolean; data?: DocumentReviewData; error?: string }>;
  onTransferAgent: (agentId: string, agentName: string) => Promise<void> | void;
  availableClinics?: { id: string; tradeName: string }[];
  onReassignClinic?: (clinicId: string) => Promise<void> | void;
  /** Só na visão da clínica — correção manual do canal de aquisição (Perfil & CRM). */
  onChangeAcquisition?: (contactId: string, channel: string | null) => Promise<void> | void;
  /** N1 — quando definido, "Ver ficha" navega pra página do paciente em vez de abrir a gaveta. */
  patientPageHref?: (conversationId: string) => string;
  /** Filtro de clínica da fila (scope admin, que vê todas juntas) — "" = todas.
   * Reaproveita availableClinics, que já lista as clínicas ativas. */
  clinicFilter?: string;
  onClinicFilterChange?: (clinicId: string) => void;
  /** Cadastra um contato novo e abre a conversa dele. `clinicId` só é usado (e obrigatório
   * na prática) no scope admin, que não está preso a uma clínica só — ver availableClinics. */
  onCreateContact?: (name: string, phone: string, clinicId?: string, extra?: NewContactExtra) => Promise<void>;
  /** F2 — número já cadastrado? (null = livre) */
  onCheckContactPhone?: (phone: string, clinicId?: string) => Promise<{ name: string; conversationId: string | null } | null>;
  onFinishAttendance: (resolutionData?: { reason: string; notes?: string; sendClosing?: boolean }) => Promise<void> | void;
  fetchProcedures: (convenioId?: string) => Promise<PlainClinicProcedureItem[]>;
  fetchDoctors?: () => Promise<{ id: number; nome: string; crm: string; especialidade: string | null }[]>;
  fetchConvenios?: () => Promise<{ id: number; nome: string }[]>;
  fetchAgenda?: (medicoId: number, date: string) => Promise<string[]>;
  fetchPatients?: (query: string) => Promise<{ id: number; nome: string; cpf: string | null }[]>;
  onScheduleConfirmed: (data: { appointmentId: string; specialty: string; doctor: string; date: string; time: string; price: string; doctorName?: string | null; rawTime?: string | null; arrivalOrder?: boolean; priceValue?: number | null; sendToPatient?: boolean }) => void;
  onSuggestIaReply?: (quotedMessageContent?: string) => Promise<string>;
  /** Copilot: 2-3 rascunhos de resposta pro atendente escolher (nunca envia
   * sozinho) — ver ai-copilot.ts. Diferente de onSuggestIaReply (1 sugestão
   * direto na caixa de texto). */
  onGenerateCopilotSuggestions?: () => Promise<string[]>;
  /** Abre chamado no GLPI a partir da última mensagem do paciente (ver
   * glpi.ts) — só passado (então só aparece no menu) pras conversas da
   * clínica TIVDC, escopo admin. */
  onOpenGlpiTicket?: () => Promise<{ success: boolean; error?: string; ticketId?: number }>;
  /** Lista as empresas (entidades) do GLPI pro seletor no cadastro do contato — mesmo
   * escopo de onOpenGlpiTicket (só TIVDC, admin). Buscado sob demanda ao abrir a edição,
   * não a cada render. */
  onListGlpiEntities?: () => Promise<{ id: number; name: string }[]>;
  /** Vincula/desvincula o contato a uma empresa do GLPI (ver Contact.glpiEntityId). */
  onUpdateContactGlpiEntity?: (glpiEntityId: number | null) => Promise<{ success: boolean; error?: string }>;
}

/** Extraído do map da lista pra virar React.memo: sem isso, cada linha era recriada
 * (e re-renderizada) a cada render de InboxLayout inteiro, inclusive a cada keystroke
 * no campo de mensagem (inputText é state do próprio InboxLayout) — travava a
 * digitação em filas com muitas conversas. Memo só recalcula quando o contato, a
 * seleção ou o callback realmente mudam. */
const ContactListItem = React.memo(function ContactListItem({
  contact: c,
  isSelected,
  onSelect,
  isChecked = false,
  selectionMode = false,
  onToggleCheck,
  onTogglePin,
  onMuteConversation,
  onArchiveConversation,
}: {
  contact: Contact;
  isSelected: boolean;
  onSelect: (id: string) => void;
  /** Seleção múltipla (atribuir em massa). Ausente = sem caixa de seleção. */
  isChecked?: boolean;
  selectionMode?: boolean;
  onToggleCheck?: (id: string) => void;
  onTogglePin?: (contactId: string, pinned: boolean) => Promise<void> | void;
  onMuteConversation?: (contactId: string, until: Date | null) => Promise<void> | void;
  onArchiveConversation?: (contactId: string, archived: boolean) => Promise<void> | void;
}) {
  const [isCardMenuOpen, setIsCardMenuOpen] = useState(false);
  const [isMuteSubmenuOpen, setIsMuteSubmenuOpen] = useState(false);

  function muteFor(hours: number | 'sempre') {
    const until = hours === 'sempre' ? new Date('2999-01-01') : new Date(Date.now() + hours * 60 * 60 * 1000);
    onMuteConversation?.(c.id, until);
    setIsMuteSubmenuOpen(false);
    setIsCardMenuOpen(false);
  }
  // Prioridade visual = mesma prioridade da ordenação da fila (urgência >
  // sem dono > resto) — "selecionada" só desempata dentro do último grupo,
  // nunca esconde uma urgência clínica ou uma conversa sem dono nenhum
  // (ver matchEscalationTrigger no webhook e computeQueueState em
  // chat-crm-adapters.ts).
  const rowColorClasses =
    c.queueState === 'URGENCIA_CLINICA'
      ? 'bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100/70 dark:hover:bg-rose-950/50'
      : isSelected
      ? 'bg-white shadow-xs ring-1 ring-slate-900/5 dark:bg-white/[0.08] dark:ring-white/10'
      : 'hover:bg-white/60 dark:hover:bg-white/[0.04]';
  // A espera é o número mais forte da linha: no lugar do horário, na cor da faixa do SLA.
  const waitClass =
    c.sla.variant === 'critical'
      ? 'text-rose-700 dark:text-rose-400'
      : c.sla.variant === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-slate-700 dark:text-slate-200';
  const showWait = c.sla.shouldDisplay && !c.hasUnseenAssignment && c.queueState !== 'REMARCACAO_PENDENTE';
  // Alerta cheio só pra quem ainda dá pra salvar: no grupo "Sem resposta há +48 h" a
  // espera fica discreta (senão quase toda a fila fica vermelha e o alarme vira ruído).
  const isStaleWait = c.sla.realWaitingMinutes > STALE_WAIT_MINUTES;
  const isCriticalChip = c.sla.variant === 'critical' && !isStaleWait;
  return (
    <div
      onClick={() => onSelect(c.id)}
      aria-current={isSelected ? 'true' : undefined}
      className={`group mx-2 my-0.5 rounded-2xl px-2.5 py-2.5 transition-colors cursor-pointer relative flex gap-3 items-start ${rowColorClasses}`}
      data-od-id={`contact-card-${c.id}`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelect(c.id);
        }}
        aria-label={`Abrir conversa com ${displayName(c)}${c.unreadCount > 0 ? `, ${c.unreadCount} não lida(s)` : ''}`}
        aria-current={isSelected ? 'true' : undefined}
        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
      />
      <Popover open={isCardMenuOpen} onOpenChange={(open) => { setIsCardMenuOpen(open); if (!open) setIsMuteSubmenuOpen(false); }}>
        <PopoverTrigger
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-1.5 right-1.5 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-opacity ${
            isCardMenuOpen || isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
          title="Mais opções"
          aria-label={`Mais opções para ${displayName(c)}`}
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </PopoverTrigger>
        <PopoverContent align="end" className="p-1 w-48" onClick={(e) => e.stopPropagation()}>
          {!isMuteSubmenuOpen ? (
            <div className="flex flex-col">
              <button
                type="button"
                className="text-left text-xs px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                onClick={() => { onTogglePin?.(c.id, !c.pinned); setIsCardMenuOpen(false); }}
              >
                {c.pinned ? 'Desfixar conversa' : 'Fixar conversa'}
              </button>
              <button
                type="button"
                className="text-left text-xs px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                onClick={() => (c.isMuted ? muteFor(0) : setIsMuteSubmenuOpen(true))}
              >
                {c.isMuted ? 'Dessilenciar' : 'Silenciar…'}
              </button>
              <button
                type="button"
                className="text-left text-xs px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                onClick={() => { onArchiveConversation?.(c.id, !c.isArchived); setIsCardMenuOpen(false); }}
              >
                {c.isArchived ? 'Desarquivar conversa' : 'Arquivar conversa'}
              </button>
            </div>
          ) : (
            <div className="flex flex-col">
              <button type="button" className="text-left text-xs px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => muteFor(8)}>8 horas</button>
              <button type="button" className="text-left text-xs px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => muteFor(24 * 7)}>1 semana</button>
              <button type="button" className="text-left text-xs px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => muteFor('sempre')}>Sempre</button>
              <button type="button" className="text-left text-xs px-2 py-1.5 rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setIsMuteSubmenuOpen(false)}>Voltar</button>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {onToggleCheck && (
        <label
          onClick={(e) => e.stopPropagation()}
          /* Cobre a foto inteira (como no app de Mensagens) em vez de ficar torta no canto dela. */
          className={`absolute left-2.5 top-2.5 z-10 flex size-10 items-center justify-center rounded-full bg-slate-100/95 dark:bg-slate-800/95 cursor-pointer transition-opacity ${
            selectionMode || isChecked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
          }`}
        >
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleCheck(c.id)}
            aria-label={`Selecionar conversa com ${displayName(c)}`}
            className="size-4 accent-emerald-600 cursor-pointer"
          />
        </label>
      )}
      <div className="relative shrink-0">
        <AvatarBadge name={c.name} photoUrl={c.avatar} size={40} />
        {c.channel === 'instagram' && (
          <span
            className="absolute -bottom-1 -right-1 size-4 bg-pink-700 border-2 border-white dark:border-slate-900 rounded-md flex items-center justify-center text-white"
            title="Canal: Instagram Direct"
          >
            <InstagramGlyph className="w-2.5 h-2.5" />
          </span>
        )}
      </div>

      {/* P4 — card em 3 linhas: quem/quando, prévia, espera + dono + não lidas. A etapa do
          funil saiu do card (fica no filtro do CRM e no painel lateral). */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className={`text-sm truncate flex items-center gap-1 text-slate-900 dark:text-slate-100 ${c.unreadCount > 0 ? 'font-bold' : 'font-semibold'}`}>
            {c.pinned && <Pin className="w-3 h-3 shrink-0 text-slate-400" aria-label="Fixada" />}
            {c.isMuted && <BellOff className="w-3 h-3 shrink-0 text-slate-400" aria-label="Silenciada" />}
            <span className="truncate">{displayName(c)}</span>
          </h3>
          {showWait ? (
            <span
              className={`shrink-0 inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                isCriticalChip ? 'font-semibold text-rose-600 dark:text-rose-400' : isStaleWait ? 'font-semibold text-slate-500 dark:text-slate-400' : waitClass
              }`}
              title={`Paciente aguardando resposta há ${c.sla.formattedTime} · última mensagem ${c.lastMessageTime}`}
            >
              {isCriticalChip ? <AlertTriangle className="w-3 h-3" aria-hidden /> : <Clock className="w-3 h-3" aria-hidden />}
              {c.sla.formattedTime}
              <span className="sr-only">
                {isCriticalChip ? ' aguardando resposta, atrasada' : ' aguardando resposta'}
              </span>
            </span>
          ) : (
            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{c.lastMessageTime}</span>
          )}
        </div>


        {/* Intenção sugerida pela IA (Jev, confiança alta) — neutra: só o SLA tem cor na linha. */}
        {c.patientIntent ? (
          <p
            className="mt-0.5 flex items-center gap-1.5 min-w-0 text-sm leading-snug"
            title={`Sugestão da IA a partir da mensagem: "${c.lastMessage}"`}
          >
            <span className="shrink-0 inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 px-1.5 py-px text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Sparkles className="w-3 h-3 text-slate-500 dark:text-slate-400" aria-hidden />
              <span className="sr-only">Sugestão da IA: </span>
              {c.patientIntent}
            </span>
            <span className="truncate text-slate-500 dark:text-slate-400">{c.lastMessage}</span>
          </p>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300 truncate leading-snug mt-0.5">{c.lastMessage}</p>
        )}

        <div className="flex items-center justify-between gap-2 mt-1">
          <span className="inline-flex items-center gap-2 min-w-0 text-xs">
            {c.clinicName && <span className="min-w-0 truncate font-medium text-slate-600 dark:text-slate-300">{c.clinicName}</span>}
            {c.hasUnseenAssignment ? (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                <Zap className="w-3 h-3" aria-hidden /> Transferida pra você
              </span>
            ) : c.queueState === 'URGENCIA_CLINICA' ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-700 px-1.5 py-px font-semibold text-white">
                <AlertTriangle className="w-3 h-3" aria-hidden /> Urgência
              </span>
            ) : c.queueState === 'REMARCACAO_PENDENTE' ? (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                <CalendarClock className="w-3 h-3" /> Remarcação pendente
              </span>
            ) : null}
            {c.autoCloseHint && (
              <span
                className="inline-flex items-center gap-1 shrink-0 text-slate-500 dark:text-slate-400"
                title="A clínica falou por último e o paciente não respondeu — o sistema finaliza sozinho após 4h úteis. Se ele responder, a conversa volta."
              >
                <Clock className="w-3 h-3" aria-hidden /> {c.autoCloseHint}
                <span className="sr-only"> (finalização automática: o paciente não respondeu; se responder, a conversa volta)</span>
              </span>
            )}
            <span
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap ${
                c.queueState === 'SEM_DONO' ? 'font-semibold text-amber-800 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'
              }`}
              title={c.queueState === 'IA_ATENDENDO' ? 'Atendida pela IA' : `Responsável: ${ownerLabel(c)}`}
            >
              {c.queueState === 'IA_ATENDENDO' ? <Bot className="w-3 h-3 shrink-0" aria-hidden /> : <User className="w-3 h-3 shrink-0" aria-hidden />}
              {/* "Sem dono" nunca é cortado (é o dado que mais importa na fila); nome longo de atendente sim. */}
              <span className={c.queueState === 'SEM_DONO' ? '' : 'max-w-[8rem] truncate'}>{c.queueState === 'IA_ATENDENDO' ? 'IA' : ownerLabel(c)}</span>
            </span>
          </span>
          {c.unreadCount > 0 && (
            <span
              className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-600 text-white text-xs font-semibold tabular-nums flex items-center justify-center"
              title={`${c.unreadCount} mensagem(ns) não lida(s)`}
              aria-label={`${c.unreadCount} não lida(s)`}
            >
              {c.unreadCount > 99 ? '99+' : c.unreadCount}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

export const InboxLayout: React.FC<InboxLayoutProps> = ({
  contacts,
  agents,
  messages,
  hasMoreMessages,
  isLoadingOlderMessages,
  isLoadingContacts = false,
  isLoadingMessages = false,
  hasMoreFinalized = false,
  isLoadingMoreFinalized = false,
  onLoadMoreFinalized,
  onLoadOlderMessages,
  attendantCapacity,
  whatsappDown = false,
  officialWhatsapp = false,
  onReopenConversation,
  unassignedWaitMinutes,
  pendingCount,
  unassignedCount,
  outboundFromDeviceStats,
  selectedContactId,
  selectedContact,
  onSelectContact,
  filterTab,
  onFilterTabChange,
  searchQuery,
  onSearchChange,
  quickReplies,
  onSaveQuickReply,
  onUpdateQuickReply,
  onDeleteQuickReply,
  onSendMessage,
  onSendMedia,
  onSendAudio,
  onShareContact,
  onSearchContacts,
  onReact,
  onToggleStar,
  onForward,
  onSearchForwardTargets,
  onAddTag,
  onRemoveTag,
  onUpdatePatient,
  onUpdateFunnelStage,
  onClaimConversation,
  onClaimNext,
  onBulkAssign,
  onTakeOverConversation,
  onLoadContactMedia,
  agentFilter,
  onAgentFilterChange,
  onReactivateAi,
  onUndoReactivateAi,
  onMarkUnread,
  onTogglePin,
  onMuteConversation,
  onArchiveConversation,
  onRetryMessage,
  onEditMessage,
  onDeleteMessage,
  onTranscribeAudio,
  onExtractInvoiceData,
  onProcessDocument,
  onTransferAgent,
  availableClinics,
  onReassignClinic,
  onChangeAcquisition,
  patientPageHref,
  clinicFilter,
  onClinicFilterChange,
  onCreateContact,
  onCheckContactPhone,
  onFinishAttendance,
  fetchProcedures,
  fetchDoctors,
  fetchConvenios,
  fetchAgenda,
  fetchPatients,
  onScheduleConfirmed,
  onSuggestIaReply,
  onGenerateCopilotSuggestions,
  onOpenGlpiTicket,
  onListGlpiEntities,
  onUpdateContactGlpiEntity,
}) => {
  const router = useRouter();
  const [composerMode, setComposerMode] = useState<'whatsapp' | 'internal_note'>('whatsapp');
  // P3: painel "Perfil & CRM" recolhível. Sem preferência salva, abre só em tela larga
  // (>= 1366px); abaixo disso abre como gaveta por cima da conversa.
  const [crmPanelPref, setCrmPanelPref] = useState<'open' | 'closed' | null>(null);
  const [isWideScreen, setIsWideScreen] = useState(true);
  useEffect(() => {
    const stored = localStorage.getItem(CRM_PANEL_STORAGE_KEY);
    if (stored === 'open' || stored === 'closed') setCrmPanelPref(stored);
    const mq = window.matchMedia('(min-width: 1366px)');
    const update = () => setIsWideScreen(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const isCrmPanelOpen = crmPanelPref ? crmPanelPref === 'open' : isWideScreen;
  const isCrmPanelOverlay = isCrmPanelOpen && !isWideScreen;
  function setCrmPanelOpen(open: boolean) {
    const value = open ? 'open' : 'closed';
    setCrmPanelPref(value);
    localStorage.setItem(CRM_PANEL_STORAGE_KEY, value);
  }
  // C5: botões flutuantes (Copiloto) somem enquanto o painel lateral está aberto —
  // cobriam o seletor de etapa e o rodapé do painel.
  useEffect(() => {
    if (selectedContact && isCrmPanelOpen) document.body.dataset.crmPanelOpen = '1';
    else delete document.body.dataset.crmPanelOpen;
    // Conversa aberta: o Copiloto sobe acima da caixa de resposta (cobria o "Enviar").
    if (selectedContact) document.body.dataset.chatOpen = '1';
    else delete document.body.dataset.chatOpen;
    return () => {
      delete document.body.dataset.crmPanelOpen;
      delete document.body.dataset.chatOpen;
    };
  }, [selectedContact, isCrmPanelOpen]);
  /** Sheet amplo com a ficha completa do paciente (Resumo/Histórico/Tags) — aberto ao
   * clicar no nome do paciente no cabeçalho da conversa. Aditivo ao painel "Perfil &
   * CRM" fixo, que continua servindo de contexto rápido enquanto atende. */
  const [isPatientRecordOpen, setIsPatientRecordOpen] = useState(false);
  // Janela de mensagens do Instagram (mesma regra do envio, ver outbound-dispatch.ts) —
  // a partir da última mensagem DO LEAD entre as carregadas.
  const lastInboundAt = useMemo(() => {
    const lastInbound = [...messages].reverse().find((m) => m.sender === 'contact' && m.sentAt);
    return lastInbound?.sentAt ? new Date(lastInbound.sentAt) : null;
  }, [messages]);
  const instagramWindow = useMemo(() => messagingWindowState(lastInboundAt), [lastInboundAt]);
  const [isReopening, setIsReopening] = useState(false);
  const [inputText, setInputText] = useState('');
  /** Mensagem fixada pelo botão "Responder" (ver MessageBubble.onReply) — mostra a
   * barra de preview acima do textarea e anexa o quotedMessageId no envio. */
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [copilotSuggestions, setCopilotSuggestions] = useState<string[]>([]);
  const [isLoadingCopilot, setIsLoadingCopilot] = useState(false);
  const [isOpeningGlpiTicket, setIsOpeningGlpiTicket] = useState(false);
  const [isReactivatingAi, setIsReactivatingAi] = useState(false);
  const [selectedDept] = useState<'todos' | Department>('todos');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);
  const [isTagFilterOpen, setIsTagFilterOpen] = useState(false);
  const tagFilterRef = useClickOutside<HTMLDivElement>(isTagFilterOpen, () => setIsTagFilterOpen(false));
  const activeFilterCount = (selectedTagFilter ? 1 : 0) + (agentFilter ? 1 : 0);
  const [visibleTabIds, setVisibleTabIds] = useState<InboxFilter[]>(DEFAULT_VISIBLE_TAB_IDS);

  // Preferência pessoal de quais abas ficam visíveis — salva só no navegador, não no banco.
  useEffect(() => {
    const saved = window.localStorage.getItem(INBOX_VISIBLE_TABS_STORAGE_KEY);
    if (!saved) return;
    try {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) setVisibleTabIds(parsed);
    } catch {
      // ignora preferência salva corrompida, mantém o padrão
    }
  }, []);

  function toggleTabVisibility(tabId: InboxFilter) {
    setVisibleTabIds((prev) => {
      const next = prev.includes(tabId) ? prev.filter((id) => id !== tabId) : [...prev, tabId];
      if (next.length === 0) return prev; // sempre deixa pelo menos 1 aba visível
      window.localStorage.setItem(INBOX_VISIBLE_TABS_STORAGE_KEY, JSON.stringify(next));
      if (!next.includes(filterTab)) onFilterTabChange(next[0]);
      return next;
    });
  }
  const [isClinicMenuOpen, setIsClinicMenuOpen] = useState(false);
  const clinicMenuRef = useClickOutside<HTMLDivElement>(isClinicMenuOpen, () => setIsClinicMenuOpen(false));
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const moreMenuRef = useClickOutside<HTMLDivElement>(isMoreMenuOpen, () => setIsMoreMenuOpen(false));
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  /** Pré-seleção vinda do DocumentReviewCard (ver handleOpenScheduleWithProcedure) —
   * undefined quando o agendamento é aberto pelo botão normal "Agendar". */
  const [scheduleModalProcedureId, setScheduleModalProcedureId] = useState<string | undefined>(undefined);
  const handleOpenScheduleWithProcedure = useCallback((clinicProcedureId?: string) => {
    setScheduleModalProcedureId(clinicProcedureId);
    setIsScheduleModalOpen(true);
  }, []);
  const [isNewContactModalOpen, setIsNewContactModalOpen] = useState(false);
  const [isQuickReplyOpen, setIsQuickReplyOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const quickReplyRef = useClickOutside<HTMLFormElement>(isQuickReplyOpen, () => setIsQuickReplyOpen(false));
  const [isNewQuickReplyModalOpen, setIsNewQuickReplyModalOpen] = useState(false);
  const [newShortcut, setNewShortcut] = useState('');
  const [newShortcutContent, setNewShortcutContent] = useState('');
  const [isSavingQuickReply, setIsSavingQuickReply] = useState(false);
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editShortcut, setEditShortcut] = useState('');
  const [editContent, setEditContent] = useState('');
  const [isSavingEditedReply, setIsSavingEditedReply] = useState(false);
  const [pendingDeleteReplyId, setPendingDeleteReplyId] = useState<string | null>(null);

  const [newTagInput, setNewTagInput] = useState('');
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [isGeneratingIa, setIsGeneratingIa] = useState(false);
  const [isSendingMedia, setIsSendingMedia] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Arrastar-e-soltar mídia no chat — mesma validação/envio do paste (sendFiles).
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);
  // Filtro "Só favoritas" — client-side sobre as mensagens já carregadas (mensagens
  // mais antigas só entram no filtro depois de "Carregar mensagens anteriores").
  const [showOnlyStarred, setShowOnlyStarred] = useState(false);
  const displayedMessages = useMemo(
    () => (showOnlyStarred ? messages.filter((m) => m.starred) : messages),
    [messages, showOnlyStarred]
  );
  // Balões memorizados: inputText é state deste componente, então cada tecla redesenhava
  // TODOS os balões da conversa aberta (centenas de nós, imagens, áudio) — a digitação
  // engasgava (26/11). Agora só redesenham quando mensagens ou ações mudam.
  const messageBubbles = useMemo(
    () =>
      displayedMessages.map((msg) => (
                    <MessageBubble
                      key={msg.id}
                      message={msg}
                      onRetry={onRetryMessage ? () => onRetryMessage(msg.id) : undefined}
                      onEditMessage={onEditMessage}
                      onDelete={onDeleteMessage && msg.canDelete ? () => onDeleteMessage(msg.id) : undefined}
                      onTranscribeAudio={onTranscribeAudio}
                      onExtractInvoiceData={onExtractInvoiceData}
                      onProcessDocument={onProcessDocument}
                      onOpenScheduleWithProcedure={handleOpenScheduleWithProcedure}
                      onRequestResend={
                        msg.mediaDownloadFailed
                          ? () => onSendMessage('Oi! Não conseguimos baixar o arquivo que você enviou por aqui. Pode tentar enviar novamente, por favor?', 'whatsapp')
                          : undefined
                      }
                      onReply={() => setReplyingTo(msg)}
                      onReact={onReact ? (emoji) => onReact(msg.id, emoji) : undefined}
                      onToggleStar={onToggleStar ? () => onToggleStar(msg.id) : undefined}
                      onForward={onForward ? (targetConversationId) => onForward(msg.id, targetConversationId) : undefined}
                      onSearchForwardTargets={onSearchForwardTargets}
                    />
                  )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayedMessages, onRetryMessage, onEditMessage, onDeleteMessage, onTranscribeAudio, onExtractInvoiceData, onProcessDocument, handleOpenScheduleWithProcedure, onSendMessage, onReact, onToggleStar, onForward, onSearchForwardTargets]
  );
  // Compartilhar contato (vCard) — clínica em 1 clique, ou qualquer contato buscado na lista.
  const [isSharingContact, setIsSharingContact] = useState(false);
  // Bandeja "+" da caixa de resposta (contato, áudio, emoji) — crítica de design: menos
  // controles à vista; anexo, respostas rápidas, IA e Enviar continuam sempre visíveis.
  const [isComposerTrayOpen, setIsComposerTrayOpen] = useState(false);
  const hasComposerTray = composerMode === 'whatsapp' && selectedContact?.channel !== 'instagram';
  const [isContactPickerOpen, setIsContactPickerOpen] = useState(false);
  const [contactSearchQuery, setContactSearchQuery] = useState('');
  const [contactSearchResults, setContactSearchResults] = useState<{ name: string; phone: string }[]>([]);
  const [isSearchingContacts, setIsSearchingContacts] = useState(false);
  // Gravação de áudio direto no navegador (voice-note nativo do WhatsApp).
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Modal de Motivo Obrigatório de Resolução
  const [isFinishModalOpen, setIsFinishModalOpen] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [showAllReasons, setShowAllReasons] = useState(false);
  // Motivos de perda cadastrados pela clínica (aparecem em "Outros motivos"). Fora do painel da
  // clínica (admin) a ação recusa e a lista fica vazia.
  const [customFinishReasons, setCustomFinishReasons] = useState<{ id: string; label: string; negative?: boolean }[]>([]);
  useEffect(() => {
    if (!isFinishModalOpen) return;
    listLossReasons()
      .then((list) => setCustomFinishReasons((list ?? []).filter((r) => customLossReasonLabel(r.id)).map((r) => ({ id: r.id, label: `Não fechou — ${r.label}`, negative: true }))))
      .catch(() => setCustomFinishReasons([]));
  }, [isFinishModalOpen]);
  // Finalizar rápido (crítica 14/10/2026): já abre com o motivo mais provável marcado
  // pela intenção do paciente (Jev) — a atendente só confirma ou troca.
  useEffect(() => {
    if (!isFinishModalOpen) return;
    setShowAllReasons(false);
    const intent = selectedContact?.patientIntent;
    setSelectedReason(
      intent === 'Confirma presença'
        ? 'CONFIRMACAO_AGENDA'
        : intent === 'Quer remarcar'
          ? 'AGENDAMENTO_REMARCADO'
          : intent === 'Quer cancelar'
            ? 'AGENDAMENTO_CANCELADO'
            : intent === 'Quer agendar'
              ? 'AGENDAMENTO_CONCLUIDO'
              : intent === 'Preço ou convênio'
                ? 'ORCAMENTO_ENVIADO'
                : 'DUVIDA_ESCLARECIDA'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir
  }, [isFinishModalOpen]);
  const [finishNotes, setFinishNotes] = useState('');
  // Despedida automática ao finalizar (src/lib/closing-message.ts): só aparece se a clínica ligou.
  const [closingSetting, setClosingSetting] = useState<{ enabled: boolean; text: string } | null>(null);
  const [sendClosing, setSendClosing] = useState(true);
  useEffect(() => {
    if (!isFinishModalOpen) return;
    setSendClosing(true);
    getClosingMessageSetting().then(setClosingSetting).catch(() => setClosingSetting(null));
  }, [isFinishModalOpen]);
  const [isFinishingAttendance, setIsFinishingAttendance] = useState(false);


  // Edição inline de dados do paciente
  const [isEditingPatient, setIsEditingPatient] = useState(false);
  const [editPatientName, setEditPatientName] = useState('');
  const [editPatientCpf, setEditPatientCpf] = useState('');
  const [editPatientPhone, setEditPatientPhone] = useState('');
  const [isSavingPatientEdits, setIsSavingPatientEdits] = useState(false);
  // Empresa (GLPI) — só existe pra conversas do TIVDC (ver onUpdateContactGlpiEntity).
  // Lista buscada sob demanda ao abrir a edição, não a cada render.
  const [editPatientGlpiEntityId, setEditPatientGlpiEntityId] = useState<number | null>(null);
  const [glpiEntities, setGlpiEntities] = useState<{ id: number; name: string }[]>([]);
  const [isLoadingGlpiEntities, setIsLoadingGlpiEntities] = useState(false);

  // Confirmação de transferência de atendimento — reatribuir um paciente pra outro
  // atendente é tão irreversível quanto finalizar o atendimento, mas antes bastava
  // 1 clique sem chance de voltar atrás.
  const [pendingTransferAgentId, setPendingTransferAgentId] = useState<string | null>(null);
  const [isHeaderTransferOpen, setIsHeaderTransferOpen] = useState(false);
  const [isTransferPopoverOpen, setIsTransferPopoverOpen] = useState(false);
  const [isTransferring, setIsTransferring] = useState(false);

  // Confirmação ao pular etapas do funil — avançar/voltar 1 etapa por vez é o
  // fluxo normal e continua em 1 clique; pular 2+ etapas de uma vez (ex: Novo
  // direto pra Agendado) é raro e fácil de fazer sem querer, então pede confirmação.
  const [pendingFunnelStage, setPendingFunnelStage] = useState<FunnelStage | null>(null);

  async function handleGenerateIaReply() {
    if (!onSuggestIaReply || isGeneratingIa) return;
    // Guarda a conversa de origem: se o atendente trocar de conversa antes da IA
    // terminar, a sugestão não pode ir parar na caixa de texto do paciente errado.
    const requestedContactId = selectedContactId;
    setIsGeneratingIa(true);
    try {
      const suggestion = await onSuggestIaReply(replyingTo?.text);
      if (!suggestion) return;
      if (requestedContactId !== selectedContactId) {
        toast('Sugestão de IA descartada: a conversa foi trocada antes de terminar de gerar.', { icon: '⚠️' });
        return;
      }
      setInputText(suggestion);
      toast.success("Rascunho de IA inserido na resposta!");
    } catch {
      toast.error("Não foi possível gerar sugestão de IA.");
    } finally {
      setIsGeneratingIa(false);
    }
  }

  async function handleGenerateCopilotSuggestions() {
    if (!onGenerateCopilotSuggestions || isLoadingCopilot) return;
    // Mesma proteção de handleGenerateIaReply — descarta se a conversa mudou
    // antes da IA terminar, pra sugestão de um paciente não aparecer na tela
    // de outro.
    const requestedContactId = selectedContactId;
    setIsLoadingCopilot(true);
    try {
      const suggestions = await onGenerateCopilotSuggestions();
      if (requestedContactId !== selectedContactId) {
        toast('Sugestões descartadas: a conversa foi trocada antes de terminar de gerar.', { icon: '⚠️' });
        return;
      }
      setCopilotSuggestions(suggestions);
      if (suggestions.length === 0) {
        toast.error("Não foi possível gerar sugestões pra essa conversa.");
      }
    } catch {
      toast.error("Não foi possível gerar sugestões pra essa conversa.");
    } finally {
      setIsLoadingCopilot(false);
    }
  }

  // Responsividade Móvel: controle de visão ('queue' | 'chat' | 'crm')
  const [mobileView, setMobileView] = useState<'queue' | 'chat' | 'crm'>(
    selectedContactId ? 'chat' : 'queue'
  );

  const handleSelectContactMobile = React.useCallback(
    (id: string) => {
      onSelectContact(id);
      setMobileView('chat');
    },
    [onSelectContact]
  );

  // Limpa o rascunho da caixa de digitação ao trocar de conversa — sem isso, um texto
  // gerado (ex: pelo "Melhorar com IA") e nunca enviado ficava ali e podia sair sem
  // querer numa conversa diferente, ou muito depois, sem ninguém perceber. Avisa quando
  // havia texto de verdade, pra quem foi interrompido no meio de uma resposta não perder
  // o rascunho sem nenhum sinal.
  React.useEffect(() => {
    setInputText((prev) => {
      if (prev.trim()) {
        toast('Rascunho descartado ao trocar de conversa.', { icon: '📝' });
      }
      return '';
    });
    setComposerMode('whatsapp');
    setPendingTransferAgentId(null);
    setPendingFunnelStage(null);
    setCopilotSuggestions([]);
    setReplyingTo(null);
    setShowOnlyStarred(false);
    if (isRecordingAudio) handleCancelRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedContactId]);

  // Solta o microfone se o componente desmontar com gravação em andamento
  // (ex: atendente navega pra outra página no meio da gravação).
  useEffect(() => {
    return () => {
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, []);

  // Rola pro fim da conversa: ao abrir/trocar de conversa sempre vai pro final (senão
  // ficava parado no topo, no meio das mensagens mais antigas). Em mensagem nova só
  // acompanha se o atendente já estava perto do fim — sem isso "Carregar mensagens
  // anteriores" (que também aumenta messages.length) seria arrastado de volta pro fim.
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const previousContactIdRef = useRef<string | null>(null);
  const previousMessageCountRef = useRef(0);

  React.useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const isNewConversation = previousContactIdRef.current !== selectedContactId;
    if (isNewConversation) {
      container.scrollTop = container.scrollHeight;
      isNearBottomRef.current = true;
    } else if (messages.length > previousMessageCountRef.current && isNearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
    }
    previousContactIdRef.current = selectedContactId;
    previousMessageCountRef.current = messages.length;
  }, [selectedContactId, messages]);

  const handleMessagesScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    isNearBottomRef.current = container.scrollHeight - container.scrollTop - container.clientHeight < 150;
  };

  const quickReplyQuery = inputText.startsWith('/') ? inputText.slice(1).toLowerCase() : '';
  const filteredQuickReplies = quickReplyQuery
    ? quickReplies.filter((reply) => reply.shortcut.toLowerCase().includes(quickReplyQuery))
    : quickReplies;

  const handleInputChange = (value: string) => {
    setInputText(value);
    if (value.startsWith('/')) {
      setIsQuickReplyOpen(true);
    } else if (isQuickReplyOpen) {
      setIsQuickReplyOpen(false);
    }
  };

  const availableTagFilters = useMemo(() => {
    const presetLabels = PRESET_TAGS.map((preset) => preset.label);
    const customTags = Array.from(new Set(contacts.flatMap((contact) => contact.tags))).filter(
      (tag) => !presetLabels.includes(tag)
    );
    return [...PRESET_TAGS, ...customTags.map((label) => ({ label, classes: tagClasses(label) }))];
  }, [contacts]);

  // useMemo é essencial aqui: sem isso, esse filter+sort roda de novo a cada
  // keystroke no campo de texto (inputText é state deste mesmo componente),
  // travando a digitação em clínicas com lista grande de conversas.
  const filteredContacts = useMemo(
    () =>
      contacts
        .filter((contact) => {
          if (selectedDept !== 'todos' && contact.department !== selectedDept) return false;
          if (selectedTagFilter && !contact.tags.includes(selectedTagFilter)) return false;
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            return (
              contact.name.toLowerCase().includes(q) ||
              contact.phone.includes(q) ||
              contact.lastMessage.toLowerCase().includes(q)
            );
          }
          return true;
        })
        // Quem espera resposta há mais tempo primeiro (ver compareQueue) — sort estável,
        // então dentro de cada grupo vale a ordem por última mensagem que vem do banco.
        .sort(compareQueue),
    [contacts, selectedDept, selectedTagFilter, searchQuery]
  );

  const [isClaimingNext, setIsClaimingNext] = useState(false);
  const claimNextButton =
    onClaimNext && !!unassignedCount ? (
      <button
        type="button"
        disabled={isClaimingNext}
        onClick={async () => {
          setIsClaimingNext(true);
          try {
            const id = await onClaimNext();
            if (id) handleSelectContactMobile(id);
          } finally {
            setIsClaimingNext(false);
          }
        }}
        className="inline-flex min-h-11 sm:min-h-9 items-center justify-center gap-2 rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-60"
      >
        <UserPlus className="w-4 h-4" aria-hidden />
        {isClaimingNext ? 'Pegando…' : 'Pegar próximo sem dono'}
      </button>
    ) : null;

  // Divisórias da fila (Prioridade / Aguardando / Sem resposta há +48 h / resto).
  const groupCounts = useMemo(() => {
    const counts: Record<QueueGroup, number> = { prioridade: 0, aguardando: 0, esquecidas: 0, resto: 0 };
    for (const c of filteredContacts) counts[queueGroup(c)]++;
    return counts;
  }, [filteredContacts]);
  const hasSeveralGroups = Object.values(groupCounts).filter((n) => n > 0).length > 1;

  // Seleção múltipla da fila (atribuir em massa) — vale pra lista que está na tela.
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set());
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);
  const toggleBulk = React.useCallback((id: string) => {
    setBulkSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  useEffect(() => {
    const visible = new Set(filteredContacts.map((c) => c.id));
    setBulkSelected((prev) => {
      const kept = [...prev].filter((id) => visible.has(id));
      return kept.length === prev.size ? prev : new Set(kept);
    });
  }, [filteredContacts]);

  // Atalhos de teclado da fila (crítica de design, out/2026). Não disparam digitando
  // num campo, com Ctrl/Alt/Cmd ou com algum diálogo aberto. "/" é a busca global.
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  // Abrir a próxima conversa ao finalizar — liga/desliga no diálogo de atalhos; fica
  // guardado neste navegador (não na conta).
  // Desligado por padrão desde 14/10/2026 (atendentes vêm do WhatsApp Web, onde nada pula sozinho).
  const [autoAdvance, setAutoAdvance] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(AUTO_ADVANCE_STORAGE_KEY) === '1') setAutoAdvance(true);
    } catch {}
  }, []);
  function toggleAutoAdvance(next: boolean) {
    setAutoAdvance(next);
    try {
      localStorage.setItem(AUTO_ADVANCE_STORAGE_KEY, next ? '1' : '0');
    } catch {}
  }
  const selectedIdRef = useRef<string | undefined>(undefined);
  selectedIdRef.current = selectedContact?.id;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      // Alt+A assume, Alt+E finaliza — teclas que mudam estado exigem Alt (recepção é
      // interrompida o tempo todo; uma letra solta não pode agir na conversa aberta).
      if (e.altKey) {
        if (e.code === 'KeyA' && selectedIdRef.current && onClaimConversation) {
          e.preventDefault();
          onClaimConversation();
        } else if (e.code === 'KeyE' && selectedIdRef.current) {
          e.preventDefault();
          setIsFinishModalOpen(true);
        }
        return;
      }
      const list = filteredContacts;
      const idx = list.findIndex((c) => c.id === selectedIdRef.current);
      if (e.key === 'ArrowDown' || e.key === 'j') {
        if (list.length === 0) return;
        e.preventDefault();
        const next = list[Math.min(idx + 1, list.length - 1)] ?? list[0];
        handleSelectContactMobile(next.id);
        document.querySelector(`[data-od-id="contact-card-${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        if (list.length === 0) return;
        e.preventDefault();
        const prev = list[Math.max(idx - 1, 0)] ?? list[0];
        handleSelectContactMobile(prev.id);
        document.querySelector(`[data-od-id="contact-card-${prev.id}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'r' && selectedIdRef.current) {
        e.preventDefault();
        document.querySelector<HTMLTextAreaElement>('[data-od-id="chat-composer-input"]')?.focus();
      } else if (e.key === 'n') {
        const next = list.find((c) => c.id !== selectedIdRef.current);
        if (!next) return;
        e.preventDefault();
        handleSelectContactMobile(next.id);
        document.querySelector(`[data-od-id="contact-card-${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'i' && selectedIdRef.current) {
        e.preventDefault();
        setComposerMode('internal_note');
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-od-id="chat-composer-input"]')?.focus());
      } else if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredContacts, handleSelectContactMobile, onClaimConversation]);

  const cloudWindowClosed =
    officialWhatsapp && composerMode === 'whatsapp' && selectedContact?.channel !== 'instagram' && !whatsappWindowOpen(lastInboundAt);
  const whatsappBlocked = (whatsappDown && composerMode === 'whatsapp' && selectedContact?.channel !== 'instagram') || cloudWindowClosed;
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !selectedContact || whatsappBlocked) return;
    await onSendMessage(inputText.trim(), composerMode, replyingTo?.id);
    setInputText('');
    setReplyingTo(null);
  };

  const ACCEPTED_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];

  // Cada arquivo vira uma mensagem própria no WhatsApp (não dá pra agrupar vários
  // anexos numa única mensagem), então ao selecionar/colar mais de um, envia em
  // sequência — evita disparos simultâneos fora de ordem no histórico da conversa.
  const [editQueue, setEditQueue] = useState<File[]>([]);
  const sendFiles = async (files: File[]) => {
    if (!selectedContact || files.length === 0) return;

    const valid: File[] = [];
    for (const file of files) {
      if (!ACCEPTED_MEDIA_TYPES.includes(file.type)) {
        toast.error(`"${file.name}": envie uma imagem (JPG, PNG, WEBP, GIF) ou um PDF.`);
        continue;
      }
      if (file.size > MAX_MEDIA_SIZE_BYTES) {
        toast.error(`"${file.name}": arquivo muito grande. O limite é 15 MB.`);
        continue;
      }
      valid.push(file);
    }
    if (valid.length === 0) return;

    // Foto (JPG/PNG/WEBP) abre o editor antes de enviar, como no WhatsApp Web; PDF e GIF vão direto.
    const toEdit = valid.filter(isEditableImage);
    const direct = valid.filter((f) => !isEditableImage(f));
    if (toEdit.length) setEditQueue((q) => [...q, ...toEdit]);
    if (direct.length === 0) return;

    setIsSendingMedia(true);
    try {
      for (const file of direct) {
        await onSendMedia(file);
      }
    } finally {
      setIsSendingMedia(false);
    }
  };

  const sendEditedImage = async (file: File, caption: string) => {
    setIsSendingMedia(true);
    try {
      await onSendMedia(file, caption);
    } finally {
      setIsSendingMedia(false);
      setEditQueue((q) => q.slice(1));
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // permite escolher os mesmos arquivos de novo depois
    await sendFiles(files);
  };

  // Cola direto na conversa uma imagem copiada (print/Ctrl+C) sem precisar salvar
  // em arquivo e usar o clipe de papel.
  const handleComposerPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (composerMode !== 'whatsapp') return;
    const files = Array.from(e.clipboardData?.items ?? [])
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (files.length === 0) return;
    e.preventDefault();
    await sendFiles(files);
  };

  // Arrastar-e-soltar mídia na coluna do chat — mesma validação/envio do paste.
  // Contador de enter/leave em vez de um boolean simples: arrastar sobre elementos
  // filhos dispara dragLeave do pai a cada troca de alvo, e um boolean piscava o
  // overlay a cada pixel de movimento.
  const handleComposerDragEnter = (e: React.DragEvent) => {
    if (composerMode !== 'whatsapp' || !selectedContact) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFile(true);
  };
  const handleComposerDragOver = (e: React.DragEvent) => {
    if (composerMode !== 'whatsapp' || !selectedContact) return;
    e.preventDefault();
  };
  const handleComposerDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setIsDraggingFile(false);
  };
  const handleComposerDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFile(false);
    if (composerMode !== 'whatsapp' || !selectedContact) return;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    await sendFiles(files);
  };

  const handleShareContact = async (target?: { name: string; phone: string }) => {
    if (!onShareContact || !selectedContact || isSharingContact) return;
    setIsSharingContact(true);
    setIsContactPickerOpen(false);
    try {
      await onShareContact(target);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível compartilhar o contato.");
    } finally {
      setIsSharingContact(false);
    }
  };

  // Busca com debounce simples ao digitar no picker de "Compartilhar contato" —
  // evita 1 requisição por tecla numa lista que pode ter muitos contatos.
  useEffect(() => {
    if (!isContactPickerOpen || !onSearchContacts) return;
    const timer = setTimeout(async () => {
      setIsSearchingContacts(true);
      try {
        const results = await onSearchContacts(contactSearchQuery);
        setContactSearchResults(results);
      } finally {
        setIsSearchingContacts(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [isContactPickerOpen, contactSearchQuery, onSearchContacts]);

  const stopRecordingTimer = () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const stopRecordingStream = () => {
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordingStreamRef.current = null;
  };

  const handleStartRecording = async () => {
    if (!onSendAudio || isRecordingAudio) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      // Ordem pensando na API oficial do WhatsApp, que aceita ogg/opus e mp4 mas NÃO webm:
      // Firefox grava ogg; Chrome (126+) grava mp4; webm só como último recurso.
      const mimeType = MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSeconds(0);
      setIsRecordingAudio(true);
      recordingTimerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    } catch {
      toast.error("Permissão de microfone negada.");
    }
  };

  const handleCancelRecording = () => {
    stopRecordingTimer();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }
    stopRecordingStream();
    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
  };

  const handleSendRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || !onSendAudio) return;
    stopRecordingTimer();
    const durationSeconds = recordingSeconds;
    recorder.onstop = async () => {
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      const extension = mimeType.includes('ogg') ? 'ogg' : 'webm';
      const file = new File([blob], `audio-${Date.now()}.${extension}`, { type: mimeType });
      stopRecordingStream();
      mediaRecorderRef.current = null;
      recordedChunksRef.current = [];
      await onSendAudio(file, durationSeconds);
    };
    if (recorder.state !== 'inactive') recorder.stop();
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
  };

  const handleAddTag = async () => {
    if (!newTagInput.trim() || !selectedContact) return;
    const tag = newTagInput.trim();
    if (!selectedContact.tags.includes(tag)) {
      await onAddTag(tag);
    }
    setNewTagInput('');
    setIsAddingTag(false);
  };

  const handleSaveNewQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShortcut || !newShortcutContent || !onSaveQuickReply) return;
    setIsSavingQuickReply(true);
    try {
      await onSaveQuickReply(newShortcut, newShortcutContent);
      toast.success("Novo atalho cadastrado com sucesso!");
      setNewShortcut('');
      setNewShortcutContent('');
      setIsNewQuickReplyModalOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível cadastrar o atalho.");
    } finally {
      setIsSavingQuickReply(false);
    }
  };

  const startEditingQuickReply = (reply: { id: string; shortcut: string; content: string }) => {
    setEditingReplyId(reply.id);
    setEditShortcut(reply.shortcut);
    setEditContent(reply.content);
  };

  const handleSaveEditedQuickReply = async () => {
    if (!editingReplyId || !editShortcut.trim() || !editContent.trim() || !onUpdateQuickReply) return;
    setIsSavingEditedReply(true);
    try {
      await onUpdateQuickReply(editingReplyId, editShortcut, editContent);
      toast.success("Atalho atualizado com sucesso!");
      setEditingReplyId(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o atalho.");
    } finally {
      setIsSavingEditedReply(false);
    }
  };

  const handleDeleteQuickReply = async (id: string) => {
    if (!onDeleteQuickReply) return;
    try {
      await onDeleteQuickReply(id);
      toast.success("Atalho excluído.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir o atalho.");
    } finally {
      setPendingDeleteReplyId(null);
    }
  };

  const handleSavePatientEdits = async () => {
    if (!editPatientName.trim()) return;
    setIsSavingPatientEdits(true);
    try {
      const result = await onUpdatePatient({
        name: editPatientName,
        cpf: editPatientCpf || undefined,
        phone: editPatientPhone || undefined,
      });
      if (result && !result.success) {
        toast.error(result.error || "Não foi possível atualizar os dados do paciente.");
        return;
      }
      if (onUpdateContactGlpiEntity && editPatientGlpiEntityId !== (selectedContact?.glpiEntityId ?? null)) {
        const glpiResult = await onUpdateContactGlpiEntity(editPatientGlpiEntityId);
        if (!glpiResult.success) {
          toast.error(glpiResult.error || "Não foi possível salvar a empresa do GLPI.");
          return;
        }
      }
      toast.success("Dados do paciente atualizados com sucesso!");
      setIsEditingPatient(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar os dados do paciente.");
    } finally {
      setIsSavingPatientEdits(false);
    }
  };


  const currentStageIndex = selectedContact ? FUNNEL_STEPS.findIndex((s) => s.id === selectedContact.funnelStage) : -1;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {whatsappDown && (
        <div role="alert" className="shrink-0 flex items-center gap-2 bg-rose-700 px-4 py-2 text-sm font-medium text-white">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />
          <span>
            <strong>WhatsApp da clínica desconectado</strong> — as mensagens não estão saindo nem chegando. Reconecte o
            WhatsApp (QR code) ou avise a equipe TIVDC. Notas internas continuam funcionando.
          </span>
        </div>
      )}
    {/* Visual "vidro" (09/11/2026, DESIGN.md §5): fila, conversa e paciente como painéis
        flutuantes sobre o gradiente. Os balões continuam sólidos (leitura do dia inteiro). */}
    <div className="soft-canvas flex flex-1 min-h-0 w-full overflow-hidden font-sans antialiased text-slate-800 dark:text-slate-100 relative md:gap-3 md:p-3">
      {/* =========================================================================
          COLUNA 1: FILA DE ATENDIMENTO (320px em Desktop)
         ========================================================================= */}
      <aside
        className={`w-full md:w-80 md:min-w-[320px] md:max-w-[320px] bg-white/70 dark:bg-[rgb(26_27_33/0.66)] md:glass-surface overflow-hidden flex-col h-full shrink-0 z-20 select-none ${
          // Some enquanto agenda — só conversa + painel de agendamento na tela; volta ao
          // normal assim que fecha. Precisa vir antes do mobileView, senão "queue" (o
          // padrão fora do mobile) sempre ganhava e escondia esse hide.
          isScheduleModalOpen ? 'hidden' : mobileView === 'queue' ? 'flex' : 'hidden md:flex'
        }`}
        data-od-id="inbox-queue-column"
      >
        {/* Header & Busca */}
        <div className="p-3.5 sm:p-4 border-b border-slate-900/[0.06] dark:border-white/[0.07] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
            <h2 className="font-bold text-slate-900 dark:text-slate-100 text-base tracking-tight flex items-center gap-2 whitespace-nowrap">
              Fila de Atendimento
            </h2>
            {/* Celular: título numa linha e botão + contadores na de baixo, alinhados à esquerda. */}
            <div className="flex w-full flex-wrap items-center justify-start gap-1.5 sm:w-auto sm:justify-end">
              {onCreateContact && (
                <button
                  type="button"
                  onClick={() => setIsNewContactModalOpen(true)}
                  className="flex items-center justify-center size-11 sm:size-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                  title="Cadastrar novo contato e iniciar conversa"
                  aria-label="Cadastrar novo contato e iniciar conversa"
                >
                  <UserPlus className="w-4 h-4" />
                </button>
              )}
              {attendantCapacity && (
                <span
                  aria-label={`${attendantCapacity.awaiting} ${attendantCapacity.awaiting === 1 ? "paciente aguardando" : "pacientes aguardando"} sua resposta`}
                  className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums text-xs font-semibold px-2 py-0.5 rounded-md border ${
                    attendantCapacity.level === "ok"
                      ? "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700"
                      : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                  }`}
                  title={
                    attendantCapacity.level === "high"
                      ? `${attendantCapacity.awaiting} pacientes estão esperando sua resposta. Responda os mais antigos antes de pegar conversas novas, ou peça ajuda a uma colega.`
                      : `Pacientes nas suas conversas esperando sua resposta agora. Conversas em que você já respondeu não contam.`
                  }
                >
                  {attendantCapacity.level === "high" ? (
                    <AlertTriangle className="w-3 h-3" aria-hidden />
                  ) : attendantCapacity.level === "busy" ? (
                    <Clock className="w-3 h-3" aria-hidden />
                  ) : (
                    <Zap className="w-3 h-3" aria-hidden />
                  )}
                  {attendantCapacity.awaiting} esperando você
                </span>
              )}
              {!(isLoadingContacts && contacts.length === 0) && (
              <span title="Quantidade de conversas na aba e com os filtros atuais" className="whitespace-nowrap tabular-nums text-xs font-semibold text-slate-500 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 rounded-md border border-slate-200/70 dark:border-slate-700">
                {filteredContacts.length} {filteredContacts.length === 1 ? "conversa" : "conversas"}
              </span>
              )}
            </div>
          </div>

          {/* Barra de Busca */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3.5 sm:top-2.5" />
            <input
              type="text"
              aria-label="Buscar conversas"
              placeholder="Buscar paciente, telefone ou mensagem…"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 text-base sm:py-2 sm:text-xs bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 border border-transparent rounded-full focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white dark:focus:bg-white/[0.12] transition-all text-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Filtro de clínica — só existe no scope admin, que vê a fila de todas juntas. */}
          {onClinicFilterChange && availableClinics && availableClinics.length > 0 && (
            <select
              aria-label="Filtrar por clínica"
              value={clinicFilter ?? ""}
              onChange={(e) => onClinicFilterChange(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-700 dark:text-slate-200"
            >
              <option value="">Todas as Clínicas</option>
              {availableClinics.map((clinic) => (
                <option key={clinic.id} value={clinic.id}>
                  {clinic.tradeName}
                </option>
              ))}
            </select>
          )}

          {/* Aviso admin: atendente respondendo direto pelo celular (fora do painel) —
              some completamente do nosso radar (nenhuma conversa/atribuição registrada),
              então é bom sinalizar quando isso está acontecendo. */}
          {outboundFromDeviceStats && outboundFromDeviceStats.total > 0 && (
            <div
              className="flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300"
              title={
                outboundFromDeviceStats.byClinic.length > 0
                  ? outboundFromDeviceStats.byClinic.map((c) => `${c.clinicName}: ${c.count}`).join('\n') +
                    (outboundFromDeviceStats.unidentified > 0 ? `\nNão identificado: ${outboundFromDeviceStats.unidentified}` : '')
                  : undefined
              }
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>
                {outboundFromDeviceStats.total} pelo celular hoje<span className="sr-only"> (respostas fora do painel)</span>
              </span>
            </div>
          )}

          {/* Abas de Filtros: Segmented Control Compacto + botão de escolher quais abas mostrar */}
          {/* As abas que não cabem quebram para a linha de baixo: com rolagem, "Finalizadas"
              aparecia cortada ("Fin…"). */}
          <div className="flex min-w-0 items-start gap-1.5">
          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-0.5 p-1 bg-slate-900/5 dark:bg-white/[0.06] rounded-2xl text-xs font-medium">
            {ALL_INBOX_TABS.filter((tab) => visibleTabIds.includes(tab.id)).map((tab) => {
              // C3: um único estilo de aba ativa. O alerta de espera sem responsável virou só
              // a cor do contador (vermelho passado o limiar) — antes a aba inteira ficava
              // rosa e parecia selecionada mesmo com "Todas" ativa.
              const isUnassignedAlert =
                tab.id === 'nao_atribuidas' &&
                unassignedWaitMinutes != null &&
                unassignedWaitMinutes >= UNASSIGNED_ALERT_THRESHOLD_MINUTES;
              const count = tab.id === 'pendentes' ? pendingCount : tab.id === 'nao_atribuidas' ? unassignedCount : null;
              const isActive = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onFilterTabChange(tab.id)}
                  aria-pressed={isActive}
                  title={isUnassignedAlert ? `Há paciente esperando há ${unassignedWaitMinutes} min sem responsável` : undefined}
                  className={`shrink-0 whitespace-nowrap flex-1 py-1.5 px-2.5 rounded-full text-xs transition-all whitespace-nowrap text-center inline-flex items-center justify-center gap-1 ${
                    isActive
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                  {!!count && (
                    <span
                      className={`min-w-[18px] px-1 rounded-md text-xs font-bold tabular-nums leading-[18px] ${
                        isUnassignedAlert
                          ? 'bg-rose-700 text-white'
                          : tab.id === 'nao_atribuidas'
                          ? 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Um botão "Filtros" (crítica #3): tag, atendente e abas visíveis num painel só,
              com a contagem de filtros ativos. As abas continuam à vista na linha. */}
          <div className="relative shrink-0" ref={tagFilterRef}>
            <button
              type="button"
              onClick={() => setIsTagFilterOpen((open) => !open)}
              aria-expanded={isTagFilterOpen}
              aria-label={activeFilterCount > 0 ? `Filtros (${activeFilterCount} ativo${activeFilterCount > 1 ? 's' : ''})` : 'Filtros'}
              className={`relative flex items-center gap-1 h-7 px-2 rounded-lg text-xs font-medium transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 ${
                activeFilterCount > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden />
              {activeFilterCount > 0 && (
                <span className="min-w-4 h-4 px-1 rounded-md bg-emerald-700 text-white text-xs font-bold leading-4 tabular-nums">{activeFilterCount}</span>
              )}
            </button>

            {isTagFilterOpen && (
              <div className="absolute right-0 w-64 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg z-30 max-h-[70vh] overflow-y-auto py-1">
                {onAgentFilterChange && ['todas', 'finalizadas', 'arquivadas'].includes(filterTab) && (
                  <div className="p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Atendente</p>
                    {/* <select> nativo, não o Select do base-ui: o controlado resetava o valor
                        ao reabrir e as ferramentas de browser não clicavam nele de forma confiável. */}
                    <select
                      value={agentFilter ?? ''}
                      onChange={(e) => onAgentFilterChange(e.target.value)}
                      aria-label="Filtrar por atendente"
                      className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <option value="">Todos os atendentes</option>
                      {agents
                        .filter((agent) => agent.name !== 'Não Atribuídas')
                        .map((agent) => (
                          <option key={agent.id} value={agent.id}>
                            {agent.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                <div className="py-1.5">
                  <p className="px-3 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Tag</p>
                  <button
                    type="button"
                    onClick={() => setSelectedTagFilter(null)}
                    className={`w-full px-3 py-1.5 text-left text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 ${
                      selectedTagFilter === null ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Todas as tags
                  </button>
                  {availableTagFilters.map((preset) => (
                    <button
                      type="button"
                      key={preset.label}
                      onClick={() => setSelectedTagFilter(selectedTagFilter === preset.label ? null : preset.label)}
                      aria-pressed={selectedTagFilter === preset.label}
                      className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center"
                    >
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border ${preset.classes} ${selectedTagFilter === preset.label ? 'ring-2 ring-emerald-500/30' : ''}`}>
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="py-1.5">
                  <p className="px-3 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Abas visíveis</p>
                  {ALL_INBOX_TABS.map((tab) => (
                    <label
                      key={tab.id}
                      className="flex items-center gap-2 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={visibleTabIds.includes(tab.id)}
                        onChange={() => toggleTabVisibility(tab.id)}
                        className="accent-emerald-600"
                      />
                      {tab.label}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          </div>


          {selectedTagFilter && (
            <button
              type="button"
              onClick={() => setSelectedTagFilter(null)}
              className="inline-flex max-w-full items-center gap-1.5 self-start rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
              aria-label={`Remover filtro de tag ${selectedTagFilter}`}
            >
              <Filter className="w-3 h-3 shrink-0" aria-hidden />
              <span className="truncate">{selectedTagFilter}</span>
              <X className="w-3 h-3 shrink-0" aria-hidden />
            </button>
          )}
        </div>

        {/* Lista de Conversas */}
        <div className="flex-1 overflow-y-auto pt-1 pb-20 sm:pb-1">
          {filteredContacts.length === 0 && isLoadingContacts ? (
            <div aria-busy="true" aria-label="Carregando conversas">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="flex items-start gap-3 px-4 py-3.5 animate-pulse motion-reduce:animate-none">
                  <div className="size-10 shrink-0 rounded-full bg-slate-200 dark:bg-slate-800" />
                  <div className="flex-1 space-y-2 pt-0.5">
                    <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-2.5 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-2.5 w-1/3 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center justify-center gap-3">
              <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700" />
              <span>{searchQuery ? `Nenhuma conversa encontrada para “${searchQuery}”.` : 'Nenhuma conversa nesta lista.'}</span>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Limpar busca
                </button>
              )}
              {/* No computador, sem conversa aberta, o botão já aparece no centro da tela. */}
              {!searchQuery && <div className={selectedContact ? undefined : 'md:hidden'}>{claimNextButton}</div>}
            </div>
          ) : (
            filteredContacts.map((c, i) => {
              const group = queueGroup(c);
              const showDivider =
                hasSeveralGroups && (i === 0 || queueGroup(filteredContacts[i - 1]) !== group);
              return (
              <React.Fragment key={c.id}>
              {showDivider && (
                <div
                  role="heading"
                  aria-level={3}
                  className="sticky top-0 z-[5] flex items-center justify-between bg-white/60 dark:bg-[rgb(26_27_33/0.7)] backdrop-blur-xl px-4 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  <span title={group === 'esquecidas' ? 'Pacientes que escreveram há mais de 48 h e ainda esperam resposta — ficam depois de quem escreveu nas últimas 48 h, para não esconder quem acabou de chegar.' : undefined}>
                    {QUEUE_GROUP_LABEL[group]}
                  </span>
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">{groupCounts[group]}</span>
                </div>
              )}
              <ContactListItem
                contact={c}
                isSelected={c.id === selectedContact?.id}
                onSelect={handleSelectContactMobile}
                isChecked={bulkSelected.has(c.id)}
                selectionMode={bulkSelected.size > 0}
                onToggleCheck={onBulkAssign ? toggleBulk : undefined}
                onTogglePin={onTogglePin}
                onMuteConversation={onMuteConversation}
                onArchiveConversation={onArchiveConversation}
              />
              </React.Fragment>
              );
            })
          )}
          {hasMoreFinalized && onLoadMoreFinalized && filteredContacts.length > 0 && (
            <div className="p-3">
              <button
                type="button"
                disabled={isLoadingMoreFinalized}
                onClick={onLoadMoreFinalized}
                title="Mostrando as finalizadas mais recentes. Para achar uma antiga, use a busca."
                className="w-full rounded-full border border-slate-300 dark:border-white/15 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-white/[0.08] disabled:opacity-60"
              >
                {isLoadingMoreFinalized ? 'Carregando…' : 'Carregar mais finalizadas'}
              </button>
            </div>
          )}
          {/* "Todas" = conversas abertas. As finalizadas ficam na aba própria — avisa no fim
              da lista para ninguém procurar um "Carregar mais" que não existe aqui. */}
          {filterTab === 'todas' && !searchQuery.trim() && (
            <div className="p-3 text-center text-xs text-slate-500 dark:text-slate-400">
              Estas são as conversas abertas.{' '}
              <button type="button" onClick={() => onFilterTabChange('finalizadas')} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                Ver finalizadas
              </button>
            </div>
          )}
        </div>
        {bulkSelected.size > 0 && onBulkAssign && (
          <div className="flex items-center gap-2 border-t border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/80 px-3 py-2 text-xs shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.25)]" role="region" aria-label="Ações com as conversas selecionadas">
            <span className="font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">{bulkSelected.size} selecionada(s)</span>
            <select
              defaultValue=""
              disabled={isBulkAssigning}
              aria-label="Atribuir conversas selecionadas a"
              onChange={async (e) => {
                const agentId = e.target.value;
                e.target.value = '';
                if (!agentId) return;
                setIsBulkAssigning(true);
                try {
                  await onBulkAssign([...bulkSelected], agentId);
                  setBulkSelected(new Set());
                } finally {
                  setIsBulkAssigning(false);
                }
              }}
              className="h-7 min-w-0 flex-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="" disabled>{isBulkAssigning ? 'Atribuindo…' : 'Atribuir a…'}</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setBulkSelected(new Set())}
              className="shrink-0 rounded-md px-2 py-1 font-semibold text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
            >
              Limpar
            </button>
          </div>
        )}

      </aside>

      {/* =========================================================================
          COLUNA 2: JANELA DE CHAT CENTRAL
         ========================================================================= */}
      <main
        className={`flex-1 flex flex-col h-full bg-white/50 dark:bg-[rgb(26_27_33/0.5)] md:glass-surface overflow-hidden min-w-0 relative ${
          mobileView === 'chat' ? 'flex' : 'hidden md:flex'
        }`}
        data-od-id="inbox-chat-column"
        onDragEnter={handleComposerDragEnter}
        onDragOver={handleComposerDragOver}
        onDragLeave={handleComposerDragLeave}
        onDrop={handleComposerDrop}
      >
        {isDraggingFile && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-emerald-600/10 dark:bg-emerald-950/40 border-2 border-dashed border-emerald-500 rounded-2xl m-2 pointer-events-none">
            <p className="px-4 py-2 rounded-lg bg-white dark:bg-slate-900 shadow-lg text-sm font-bold text-emerald-700 dark:text-emerald-400">
              Solte para enviar
            </p>
          </div>
        )}
        {!selectedContact ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500 dark:text-slate-400 gap-4">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800">
              <MessageSquare className="w-8 h-8" />
            </div>

            {contacts.length === 0 && isLoadingContacts ? (
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400" role="status">Carregando conversas…</p>
            ) : contacts.length === 0 ? (
              <div className="max-w-md space-y-1.5 bg-white/80 dark:bg-white/[0.05] p-6 rounded-[1.75rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] shadow-sm">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Nenhuma conversa aberta nesta caixa de entrada
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                  {unassignedCount
                    ? `${unassignedCount} ${unassignedCount === 1 ? 'conversa está' : 'conversas estão'} sem dono nesta clínica.`
                    : 'Assim que um paciente mandar uma mensagem pelo WhatsApp, a conversa aparece aqui.'}
                </p>
              </div>
            ) : (
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Selecione uma conversa na fila à esquerda para iniciar o atendimento.
              </p>
            )}
            {claimNextButton}

            <FeedbackWidget
              admin={Boolean(onClinicFilterChange)}
              trigger={
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/60 border border-violet-200 dark:border-violet-800 px-3 py-2 rounded-lg hover:bg-violet-100 dark:hover:bg-violet-900 transition-colors cursor-pointer">
                  <MessageSquarePlus className="w-3.5 h-3.5" /> Relatar bug ou sugestão
                </span>
              }
            />
          </div>
        ) : (
          <>
            {/* Header da Conversa */}
            <header className="h-16 bg-white/70 dark:bg-white/[0.03] backdrop-blur-xl border-b border-slate-900/[0.06] dark:border-white/[0.07] px-3 sm:px-5 flex items-center justify-between shrink-0 z-10">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  onClick={() => setMobileView('queue')}
                  className="md:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                  title="Voltar para a fila"
                  aria-label="Voltar para a fila"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <AvatarBadge name={displayName(selectedContact)} photoUrl={selectedContact.avatar} size={38} className="ring-2 ring-slate-100 dark:ring-slate-800 shadow-sm shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        patientPageHref ? router.push(patientPageHref(selectedContact.id)) : setIsPatientRecordOpen(true)
                      }
                      className="font-semibold text-slate-900 dark:text-slate-100 text-base truncate hover:underline decoration-slate-400 underline-offset-2"
                      title="Ver ficha completa do paciente"
                    >
                      {displayName(selectedContact)}
                    </button>
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium shrink-0"
                      title="Conversa pelo WhatsApp"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden></span>
                      WhatsApp
                    </span>
                    {selectedContact.clinicName && (
                      onReassignClinic && availableClinics && availableClinics.length > 0 ? (
                        <div className="relative" ref={clinicMenuRef}>
                          <button
                            type="button"
                            onClick={() => setIsClinicMenuOpen((open) => !open)}
                            title="Clique para corrigir a clínica desta conversa"
                            className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-medium truncate hover:bg-sky-100 dark:hover:bg-sky-900 transition-colors"
                          >
                            {selectedContact.clinicName}
                          </button>
                          {isClinicMenuOpen && (
                            <div className="absolute left-0 mt-1 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-2 z-50 animate-in fade-in zoom-in-95 text-xs font-medium max-h-64 overflow-y-auto">
                              <div className="px-3 py-1 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 mb-1">
                                Corrigir Clínica Desta Conversa
                              </div>
                              {availableClinics.map((clinic) => (
                                <button
                                  key={clinic.id}
                                  onClick={() => {
                                    onReassignClinic(clinic.id);
                                    setIsClinicMenuOpen(false);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                                >
                                  <span className="truncate">{clinic.tradeName}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-medium truncate">
                          {selectedContact.clinicName}
                        </span>
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                      {selectedContact.channel === 'instagram' ? (
                        <>
                          <InstagramGlyph className="w-3 h-3 text-pink-600 dark:text-pink-400" />
                          {selectedContact.instagramUsername ? `@${selectedContact.instagramUsername}` : 'Instagram Direct'}
                        </>
                      ) : (
                        formatPhone(selectedContact.phone)
                      )}
                    </p>
                    {selectedContact.acquisitionChannel && (
                      <AcquisitionBadge channel={selectedContact.acquisitionChannel} detail={selectedContact.acquisitionDetail} />
                    )}
                  </div>
                </div>
              </div>

              {/* Ações do Header: atendente, agendar (secundário) e menu */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setCrmPanelOpen(!isCrmPanelOpen)}
                  aria-label={isCrmPanelOpen ? 'Esconder painel do paciente' : 'Mostrar painel do paciente'}
                  title={isCrmPanelOpen ? 'Esconder painel do paciente' : 'Mostrar painel do paciente'}
                  aria-pressed={isCrmPanelOpen}
                  className="hidden lg:flex size-9 items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100"
                >
                  {isCrmPanelOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
                </button>
                {(!selectedContact.responsibleAgent || selectedContact.responsibleAgent.toLowerCase() === "não atribuído") ? (
                  onClaimConversation && (
                      <button
                        onClick={() => onClaimConversation()}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 motion-reduce:active:scale-100"
                        title={
                          attendantCapacity?.level === "high"
                            ? `Atenção: ${attendantCapacity.awaiting} pacientes já esperam sua resposta. Dá para assumir, mas veja se uma colega está mais livre.`
                            : "Assumir esta conversa para o seu atendimento"
                        }
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span className="whitespace-nowrap">Assumir</span>
                      </button>
                  )
                ) : (
                  // Clicar no atendente abre a transferência aqui mesmo (antes ficava só na
                  // lateral, com a dica num tooltip). Confirmação é a mesma da lateral.
                  <Popover open={isHeaderTransferOpen} onOpenChange={setIsHeaderTransferOpen}>
                    <PopoverTrigger
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700"
                      aria-label={`Atendente: ${selectedContact.responsibleAgent}. Transferir conversa`}
                    >
                      <span className="text-slate-500 dark:text-slate-400 font-normal hidden sm:inline">Atendente:</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[100px]">{selectedContact.responsibleAgent}</span>
                      <ChevronDown className="w-3 h-3 text-slate-500" aria-hidden />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-56 p-1">
                      <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-slate-500 dark:text-slate-400">Transferir para</p>
                      <div className="max-h-64 overflow-y-auto">
                        {agents.map((agent) => {
                          const isCurrent = agent.name === selectedContact.responsibleAgent;
                          return (
                            <button
                              key={agent.id}
                              type="button"
                              disabled={isCurrent}
                              onClick={() => {
                                setIsHeaderTransferOpen(false);
                                setPendingTransferAgentId(agent.id);
                              }}
                              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 disabled:hover:bg-transparent"
                            >
                              <span className={isCurrent ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-medium text-slate-800 dark:text-slate-100'}>{agent.name}</span>
                              {isCurrent && <span className="text-slate-500 dark:text-slate-400">Atual</span>}
                            </button>
                          );
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}


                <button
                  onClick={() => handleOpenScheduleWithProcedure(undefined)}
                  className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-full transition-all active:scale-[0.98]"
                  title="Criar novo agendamento de consulta ou exame"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span className="whitespace-nowrap">Novo Agendamento</span>
                </button>

                {/* Menu de Ações da Conversa (...) */}
                <div className="relative" ref={moreMenuRef}>
                  <button
                    onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
                    className="p-2 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
                    title="Menu de Ações do Atendimento"
                    aria-label="Menu de Ações do Atendimento"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {isMoreMenuOpen && (
                    <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1.5 z-50 animate-in fade-in zoom-in-95 text-xs font-medium">
                      <button
                        onClick={() => handleOpenScheduleWithProcedure(undefined)}
                        className="sm:hidden w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                      >
                        <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Novo Agendamento</span>
                      </button>

                      <button
                        onClick={async () => {
                          setIsMoreMenuOpen(false);
                          if (!onMarkUnread) return;
                          try {
                            await onMarkUnread();
                            toast.success("Conversa marcada como não lida!");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "Não foi possível marcar como não lida.");
                          }
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
                        <span>Marcar como Não Lida</span>
                      </button>

                      <button
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          // Com dono: abre a mesma transferência do cabeçalho. Sem dono (ou no
                          // celular, onde o cabeçalho é compacto): painel do paciente, seção Transferir.
                          const hasOwner = selectedContact.responsibleAgent && selectedContact.responsibleAgent.toLowerCase() !== 'não atribuído';
                          if (hasOwner && window.matchMedia('(min-width: 640px)').matches) {
                            setIsHeaderTransferOpen(true);
                          } else {
                            setCrmPanelOpen(true);
                            setMobileView('crm');
                          }
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-purple-600" />
                        <span>Transferir conversa</span>
                      </button>

                      {patientPageHref && (
                        <button
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            router.push(`/clinic/tarefas?c=${selectedContact.id}`);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                        >
                          <ListTodo className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Criar tarefa</span>
                        </button>
                      )}

                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(window.location.href);
                          toast.success("Link da conversa copiado!");
                          setIsMoreMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                      >
                        <Copy className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copiar Link da Conversa</span>
                      </button>

                      {onOpenGlpiTicket && (
                        <button
                          disabled={isOpeningGlpiTicket}
                          onClick={async () => {
                            setIsMoreMenuOpen(false);
                            setIsOpeningGlpiTicket(true);
                            try {
                              const result = await onOpenGlpiTicket();
                              if (result.success) {
                                toast.success(`Chamado #${result.ticketId} aberto no GLPI!`);
                              } else {
                                toast.error(result.error || "Não foi possível abrir o chamado no GLPI.");
                              }
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "Não foi possível abrir o chamado no GLPI.");
                            } finally {
                              setIsOpeningGlpiTicket(false);
                            }
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 disabled:opacity-50"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5 text-indigo-600" />
                          <span>{isOpeningGlpiTicket ? "Abrindo chamado..." : "Abrir Chamado no GLPI"}</span>
                        </button>
                      )}

                      {onReactivateAi && (selectedContact.queueState === 'HUMANO_ATENDENDO' || selectedContact.queueState === 'AGUARDANDO_PACIENTE') && selectedContact.responsibleAgent !== 'Não Atribuído' && (
                        <button
                          onClick={async () => {
                            setIsMoreMenuOpen(false);
                            setIsReactivatingAi(true);
                            const conversationId = selectedContact.id;
                            try {
                              const result = await onReactivateAi();
                              if (!result.success) toast.error(result.message || "Não foi possível devolver o atendimento pra IA.");
                              else
                                toast.success("Atendimento devolvido pra IA.", {
                                  duration: 8000,
                                  action: onUndoReactivateAi
                                    ? { label: "Desfazer", onClick: () => onUndoReactivateAi(conversationId) }
                                    : undefined,
                                });
                            } finally {
                              setIsReactivatingAi(false);
                            }
                          }}
                          disabled={isReactivatingAi}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-violet-700 dark:text-violet-300 disabled:opacity-50"
                          title="Devolver este atendimento pra IA responder"
                        >
                          <Bot className="w-3.5 h-3.5" />
                          <span>{isReactivatingAi ? "Devolvendo..." : "Devolver pra IA"}</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setIsFinishModalOpen(true);
                          setIsMoreMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 text-rose-600 border-t border-slate-100 dark:border-slate-800"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Finalizar Atendimento</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Trava de intervenção: avisa quando a conversa aberta pertence a outro
               atendente e deixa assumir com 1 clique (reatribui à força, ver
               takeOverConversation em actions/inbox.ts — diferente de "Atribuir pra Mim",
               que só funciona em conversa sem dono). */}
            {selectedContact.assignedToOther && onTakeOverConversation && (
              <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-xs">
                <span className="text-amber-800 dark:text-amber-300">
                  Esta conversa está com <strong>{selectedContact.responsibleAgent}</strong>. Se você responder, ela passa a ser sua.
                </span>
                <button
                  type="button"
                  onClick={() => onTakeOverConversation()}
                  className="shrink-0 px-2.5 py-1 rounded-md font-semibold text-amber-900 dark:text-amber-100 bg-amber-200 dark:bg-amber-900 hover:bg-amber-300 dark:hover:bg-amber-800 transition-colors"
                >
                  Assumir
                </button>
              </div>
            )}

            {(onToggleStar || messages.some((m) => m.starred)) && (
              <div className="flex justify-end px-3 sm:px-6 pt-2 bg-slate-100 dark:bg-slate-950/60">
                <button
                  type="button"
                  onClick={() => setShowOnlyStarred((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                    showOnlyStarred
                      ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                  title="Mostrar só as mensagens favoritas"
                >
                  <Star className={`w-3 h-3 ${showOnlyStarred ? 'fill-amber-500 text-amber-500' : ''}`} />
                  <span>Só favoritas</span>
                </button>
              </div>
            )}

            {/* Área de Mensagens */}
            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 p-3 sm:p-6 space-y-3 bg-slate-100/70 dark:bg-black/25"
              data-od-id="chat-messages-area"
            >
              {displayedMessages.length === 0 && isLoadingMessages && !showOnlyStarred ? (
                <div aria-busy="true" aria-label="Carregando mensagens" className="space-y-3 animate-pulse motion-reduce:animate-none">
                  {["w-2/5", "w-1/2 ml-auto", "w-1/3", "w-3/5 ml-auto", "w-2/5"].map((w, i) => (
                    <div key={i} className={`h-12 rounded-2xl bg-white dark:bg-slate-800/70 ${w}`} />
                  ))}
                </div>
              ) : displayedMessages.length === 0 ? (
                <p className="text-center text-xs text-slate-500 dark:text-slate-400 mt-8">
                  {showOnlyStarred ? 'Nenhuma mensagem favorita nesta conversa.' : 'Nenhuma mensagem ainda nesta conversa.'}
                </p>
              ) : (
                <>
                  {hasMoreMessages && !showOnlyStarred && (
                    <div className="flex justify-center pb-2">
                      <button
                        type="button"
                        onClick={onLoadOlderMessages}
                        disabled={isLoadingOlderMessages}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed shadow-sm"
                      >
                        {isLoadingOlderMessages ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Carregando…</span>
                          </>
                        ) : (
                          <span>Carregar mensagens anteriores</span>
                        )}
                      </button>
                    </div>
                  )}
                  {messageBubbles}
                </>
              )}
            </div>

            {/* Barra de Envio Inferior: toggle integrado no topo do input */}
            <footer className="p-2.5 sm:p-3.5 bg-white/70 dark:bg-white/[0.03] backdrop-blur-xl border-t border-slate-900/[0.06] dark:border-white/[0.07] shrink-0">
              {cloudWindowClosed ? (
                <div id="composer-notice" className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden />
                    O paciente não escreve há mais de 24 h: pela API oficial só sai mensagem aprovada pela Meta.
                  </span>
                  {onReopenConversation && (
                    <button
                      type="button"
                      disabled={isReopening}
                      onClick={async () => {
                        setIsReopening(true);
                        try {
                          await onReopenConversation();
                        } finally {
                          setIsReopening(false);
                        }
                      }}
                      className="rounded-full bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {isReopening ? 'Enviando…' : 'Retomar conversa'}
                    </button>
                  )}
                </div>
              ) : whatsappBlocked ? (
                <p id="composer-notice" className="mb-2 flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  WhatsApp desconectado: a mensagem não sairia. Use “Nota Interna” ou reconecte o WhatsApp.
                </p>
              ) : selectedContact.assignedToOther && composerMode === 'whatsapp' ? (
                <p id="composer-notice" className="mb-2 flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  Conversa de {selectedContact.responsibleAgent.split(' ')[0]} — ao responder, ela passa para você.
                </p>
              ) : null}
              <form ref={quickReplyRef} onSubmit={handleSendMessage} className="relative">
                {isQuickReplyOpen && (
                  <div className="absolute bottom-full left-0 mb-2 w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-2 z-30 max-h-64 overflow-y-auto animate-in fade-in slide-in-from-bottom-2 duration-150">
                    <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        Respostas Rápidas
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsNewQuickReplyModalOpen(true)}
                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        Gerenciar
                      </button>
                    </div>

                    {filteredQuickReplies.length === 0 ? (
                      <p className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
                        Nenhuma resposta rápida cadastrada ainda.
                      </p>
                    ) : (
                      filteredQuickReplies.map((reply) => (
                        <button
                          key={reply.id}
                          type="button"
                          onClick={() => {
                            setInputText(
                              fillCannedVariables(reply.content, {
                                nome: selectedContact.name,
                                medico: selectedContact.preferredDoctor,
                                clinica: selectedContact.clinicName,
                              })
                            );
                            setIsQuickReplyOpen(false);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors border-b border-slate-50 dark:border-slate-800 last:border-0"
                        >
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400 text-xs">{reply.shortcut}</p>
                          <p className="text-slate-600 dark:text-slate-300 text-xs truncate mt-0.5">{reply.content}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}

                <PatientSuggestionBanner conversationId={selectedContact.id} />


                <div
                  className={`rounded-2xl border overflow-hidden shadow-sm transition-colors ${
                    composerMode === 'internal_note'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 focus-within:ring-2 focus-within:ring-amber-200 dark:focus-within:ring-amber-900'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 focus-within:border-slate-300 dark:focus-within:border-slate-700 focus-within:ring-4 focus-within:ring-slate-200/60 dark:focus-within:ring-slate-800/60'
                  }`}
                >
                  {/* Toggle de Modo: integrado no topo do card do input */}
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <div className="inline-flex p-0.5 bg-slate-900/5 dark:bg-white/[0.06] rounded-full text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => setComposerMode('whatsapp')}
                        className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs transition-all ${
                          composerMode === 'whatsapp'
                            ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                        }`}
                      >
                        {selectedContact?.channel === 'instagram' ? (
                          <InstagramGlyph className="w-3.5 h-3.5" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5" />
                        )}
                        <span>{selectedContact?.channel === 'instagram' ? 'Instagram' : 'WhatsApp'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setComposerMode('internal_note')}
                        className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs transition-all ${
                          composerMode === 'internal_note'
                            ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 font-semibold shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Nota Interna</span>
                      </button>
                    </div>

                    {composerMode === 'internal_note' && (
                      <span className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1 font-semibold">
                        <Lock className="w-3 h-3" /> O paciente não vê
                      </span>
                    )}
                  </div>

                  {selectedContact?.channel === 'instagram' && composerMode === 'whatsapp' && instagramWindow !== 'OPEN' && (
                    <div className="flex items-start gap-2 px-3 py-1.5 border-b border-amber-200/70 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
                      <Clock className="w-3 h-3 mt-0.5 shrink-0" />
                      <span>
                        {instagramWindow === 'HUMAN_AGENT'
                          ? 'Última mensagem do lead há mais de 24h — o Instagram só aceita resposta humana até 7 dias.'
                          : 'Mais de 7 dias sem mensagem do lead — o Instagram não permite responder até ele escrever de novo.'}
                      </span>
                    </div>
                  )}

                  {replyingTo && (
                    <div className="flex items-start gap-2 px-3 py-2 border-b border-slate-200/70 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40">
                      <div className="flex-1 min-w-0 rounded-lg border-l-[3px] border-emerald-500 bg-black/5 dark:bg-white/5 px-2.5 py-1.5">
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {replyingTo.sender === 'agent' ? 'Você' : replyingTo.senderName || selectedContact?.name || 'Contato'}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400 italic">
                          {replyingTo.deleted ? 'Mensagem apagada' : replyingTo.text || '📎 Mídia'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        aria-label="Cancelar resposta"
                        title="Cancelar resposta"
                        className="shrink-0 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {isRecordingAudio ? (
                    <div className="flex items-center gap-3 px-3 py-3">
                      <span className="relative flex h-2.5 w-2.5 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                      </span>
                      <span className="flex-1 text-xs sm:text-sm font-mono text-slate-600 dark:text-slate-300">
                        Gravando áudio... {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:
                        {String(recordingSeconds % 60).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={handleCancelRecording}
                        aria-label="Cancelar gravação"
                        title="Cancelar gravação"
                        className="flex items-center justify-center w-9 h-9 text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleSendRecording}
                        aria-label="Enviar áudio"
                        title="Enviar áudio"
                        className="flex items-center justify-center w-9 h-9 text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                  <textarea
                    data-od-id="chat-composer-input"
                    rows={2}
                    value={inputText}
                    onChange={(e) => handleInputChange(e.target.value)}
                    onPaste={handleComposerPaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage(e);
                      }
                    }}
                    placeholder={
                      composerMode === 'internal_note'
                        ? 'Escreva uma instrução interna para a equipe...'
                        : selectedContact && !selectedContact.isAssignedToViewer
                        ? 'Digite a resposta para o paciente… (ao responder, a conversa passa a ser sua)'
                        : 'Digite a resposta para o paciente…'
                    }
                    className="w-full p-3 bg-transparent text-base sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none resize-none"
                  />

                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
                      {composerMode === 'whatsapp' && selectedContact?.channel !== 'instagram' && (
                        <>
                          {editQueue[0] && (
                            <ImageEditorDialog
                              file={editQueue[0]}
                              remaining={editQueue.length - 1}
                              onSend={sendEditedImage}
                              onCancel={() => setEditQueue((q) => q.slice(1))}
                            />
                          )}
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                            multiple
                            onChange={handleFileSelected}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isSendingMedia}
                            className="flex items-center justify-center w-9 h-9 text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors disabled:opacity-50"
                            title="Anexar imagem ou PDF para enviar ao paciente"
                            aria-label="Anexar imagem ou PDF para enviar ao paciente"
                          >
                            <Paperclip className={`w-4 h-4 ${isSendingMedia ? 'animate-pulse' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsComposerTrayOpen((open) => !open)}
                            aria-expanded={isComposerTrayOpen}
                            aria-label={isComposerTrayOpen ? 'Esconder mais opções' : 'Mais opções: contato, áudio e emoji'}
                            title={isComposerTrayOpen ? 'Esconder' : 'Contato, áudio e emoji'}
                            className={`flex shrink-0 items-center justify-center w-9 h-9 rounded-lg transition-colors ${
                              isComposerTrayOpen
                                ? 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Plus className={`w-4 h-4 transition-transform ${isComposerTrayOpen ? 'rotate-45' : ''}`} />
                          </button>
                          <span className={isComposerTrayOpen ? 'contents' : 'hidden'}>
                          {onShareContact && (
                            <Popover open={isContactPickerOpen} onOpenChange={setIsContactPickerOpen}>
                              <PopoverTrigger
                                render={
                                  <button
                                    type="button"
                                    disabled={isSharingContact}
                                    className="flex items-center justify-center w-9 h-9 text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors disabled:opacity-50"
                                    title="Compartilhar contato"
                                    aria-label="Compartilhar contato"
                                  />
                                }
                              >
                                <IdCard className={`w-4 h-4 ${isSharingContact ? 'animate-pulse' : ''}`} />
                              </PopoverTrigger>
                              <PopoverContent align="start" className="p-0 w-72">
                                <Command shouldFilter={false}>
                                  <CommandInput
                                    placeholder="Buscar contato..."
                                    value={contactSearchQuery}
                                    onValueChange={setContactSearchQuery}
                                  />
                                  <CommandList>
                                    <CommandGroup heading="Rápido">
                                      <CommandItem
                                        value="__clinica__"
                                        onSelect={() => handleShareContact()}
                                        className="text-xs"
                                      >
                                        <span className="font-semibold">Contato da clínica</span>
                                      </CommandItem>
                                    </CommandGroup>
                                    <CommandGroup heading="Contatos">
                                      {isSearchingContacts ? (
                                        <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">Buscando...</p>
                                      ) : contactSearchResults.length === 0 ? (
                                        <CommandEmpty className="text-xs text-slate-500 dark:text-slate-400">
                                          Nenhum contato encontrado.
                                        </CommandEmpty>
                                      ) : (
                                        contactSearchResults.map((c) => (
                                          <CommandItem
                                            key={c.phone}
                                            value={c.phone}
                                            onSelect={() => handleShareContact({ name: c.name, phone: c.phone })}
                                            className="justify-between text-xs"
                                          >
                                            <span className="font-medium truncate">{displayName(c)}</span>
                                            <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">{c.phone}</span>
                                          </CommandItem>
                                        ))
                                      )}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                          )}
                          {onSendAudio && (
                            <button
                              type="button"
                              onClick={handleStartRecording}
                              className="flex items-center justify-center w-9 h-9 text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                              title="Gravar áudio"
                              aria-label="Gravar áudio"
                            >
                              <Mic className="w-4 h-4" />
                            </button>
                          )}
                          </span>
                        </>
                      )}

                      <span className={hasComposerTray && !isComposerTrayOpen ? 'hidden' : 'contents'}>
                      <Popover open={isEmojiPickerOpen} onOpenChange={setIsEmojiPickerOpen}>
                        <PopoverTrigger
                          render={
                            <button
                              type="button"
                              className="flex items-center justify-center w-9 h-9 text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                              title="Inserir emoji"
                              aria-label="Inserir emoji"
                            />
                          }
                        >
                          <Smile className="w-4 h-4" />
                        </PopoverTrigger>
                        <PopoverContent align="start" className="p-2 w-auto">
                          <div className="grid grid-cols-8 gap-1">
                            {COMPOSER_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => {
                                  setInputText((prev) => prev + emoji);
                                  setIsEmojiPickerOpen(false);
                                }}
                                className="w-7 h-7 flex items-center justify-center text-base rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </PopoverContent>
                      </Popover>
                      </span>

                      <button
                        type="button"
                        onClick={() => setIsQuickReplyOpen(!isQuickReplyOpen)}
                        className="flex shrink-0 items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                        title="Abrir menu de respostas rápidas"
                        aria-label="Respostas rápidas"
                      >
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        <span className="hidden sm:inline">/respostas</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleGenerateIaReply}
                        disabled={isGeneratingIa}
                        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-500 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-all"
                        title="Sugerir resposta com IA baseada no contexto do paciente"
                        aria-label="Melhorar com IA"
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${isGeneratingIa ? 'animate-spin text-emerald-600' : ''}`} />
                        <span className="hidden sm:inline whitespace-nowrap">{isGeneratingIa ? 'Gerando…' : 'Melhorar com IA'}</span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={!inputText.trim() || whatsappBlocked}
                      title={cloudWindowClosed ? 'Paciente sem mensagem há mais de 24 h — use “Retomar conversa”.' : whatsappBlocked ? 'WhatsApp desconectado — a mensagem não sairia. Use uma nota interna ou reconecte o WhatsApp.' : undefined}
                      className={`flex shrink-0 items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 motion-reduce:active:scale-100 ${
                        !inputText.trim() || whatsappBlocked
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                          : composerMode === 'internal_note'
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <span>{composerMode === 'internal_note' ? 'Salvar Nota' : 'Enviar'}</span>
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  </>
                  )}
                </div>
              </form>
            </footer>
          </>
        )}
      </main>

      {/* =========================================================================
          COLUNA 3: PAINEL DO CONTATO & CRM
         ========================================================================= */}
      {selectedContact && (
        <aside
          className={`w-full lg:w-[320px] lg:min-w-[320px] lg:max-w-[320px] bg-slate-50/80 dark:bg-[rgb(26_27_33/0.66)] md:glass-surface flex-col h-full shrink-0 overflow-y-auto ${
            mobileView === 'crm'
              ? 'flex absolute inset-0 z-40 bg-slate-50 dark:bg-slate-900 animate-in slide-in-from-right duration-200'
              // Esconde enquanto o painel de agendamento está aberto — os dois disputam a
              // mesma faixa lateral, e mostrar os três (contatos + CRM + agendamento) juntos
              // deixava a conversa espremida demais.
              : isScheduleModalOpen || !isCrmPanelOpen
                ? 'hidden'
                : isCrmPanelOverlay
                  // P3: notebook (< 1366px) — gaveta por cima da conversa, não espreme o chat.
                  ? 'hidden lg:flex lg:absolute lg:inset-y-3 lg:right-3 lg:!h-auto lg:z-30 lg:shadow-2xl animate-in slide-in-from-right duration-200'
                  : 'hidden lg:flex'
          }`}
          data-od-id="inbox-crm-column"
        >
          <div className="px-4 pt-4 pb-1 flex items-center justify-between">
            <h3 className="font-bold tracking-tight text-slate-900 dark:text-slate-100 text-lg">
              Paciente
            </h3>
            <button
              type="button"
              onClick={() => {
                if (mobileView === 'crm') setMobileView('chat');
                else setCrmPanelOpen(false);
              }}
              aria-label="Fechar painel"
              title="Fechar painel"
              className="size-11 -mr-2.5 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-full transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 space-y-4">
            {/* Card 0: Copilot de sugestões de resposta */}
            {onGenerateCopilotSuggestions && (
              <div className="bg-white/80 dark:bg-white/[0.05] rounded-[1.25rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    Copiloto
                  </h4>
                  <button
                    type="button"
                    onClick={handleGenerateCopilotSuggestions}
                    disabled={isLoadingCopilot}
                    className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:opacity-50 flex items-center gap-1"
                  >
                    <Sparkles className={`w-3 h-3 ${isLoadingCopilot ? 'animate-spin' : ''}`} />
                    {isLoadingCopilot ? 'Gerando…' : copilotSuggestions.length > 0 ? 'Gerar de novo' : 'Gerar sugestões'}
                  </button>
                </div>

                {!isLoadingCopilot && copilotSuggestions.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Peça pra IA rascunhar 2-3 respostas com base no histórico dessa conversa. Nada é enviado sem você escolher.
                  </p>
                )}

                {copilotSuggestions.length > 0 && (
                  <div className="space-y-2">
                    {copilotSuggestions.map((suggestion, index) => (
                      <div
                        key={index}
                        className="rounded-2xl bg-slate-900/[0.04] dark:bg-white/[0.04] p-3 space-y-2"
                      >
                        <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                          {suggestion}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInputText(suggestion);
                              toast.success("Sugestão inserida na resposta!");
                            }}
                            className="flex-1 px-2 py-1 text-xs font-semibold rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-white/[0.14] transition-colors"
                          >
                            Inserir no chat
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSendMessage(suggestion, 'whatsapp');
                              setCopilotSuggestions([]);
                            }}
                            className="flex-1 px-2 py-1 text-xs font-semibold rounded-full bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                          >
                            Enviar direto
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Card 1: Perfil do Contato */}
            <div className="bg-white/80 dark:bg-white/[0.05] rounded-[1.25rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-900/[0.07] dark:border-white/[0.07] pb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarBadge name={displayName(selectedContact)} photoUrl={selectedContact.avatar} size={44} className="ring-2 ring-white/80 dark:ring-white/10 shadow-sm shrink-0" />
                  <div className="min-w-0">
                    <h4 className="font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-sm truncate">
                      {displayName(selectedContact)}
                    </h4>
                    {selectedContact.channel === 'instagram' && !selectedContact.phone ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1 mt-0.5">
                        <InstagramGlyph className="w-3 h-3" />
                        {selectedContact.instagramUsername ? `@${selectedContact.instagramUsername}` : 'Instagram Direct'}
                      </p>
                    ) : (
                    <div className="flex items-center gap-1 mt-0.5">
                      <a
                        href={`tel:${selectedContact.phone}`}
                        className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1 hover:text-emerald-700 dark:hover:text-emerald-400"
                        title="Ligar para o paciente"
                      >
                        <Phone className="w-3 h-3" /> {formatPhone(selectedContact.phone)}
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedContact.phone);
                          toast.success("Telefone copiado!");
                        }}
                        className="p-1.5 -m-1 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-full"
                        title="Copiar telefone"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => {
                    setEditPatientName(selectedContact.name);
                    setEditPatientCpf(selectedContact.cpf || '');
                    setEditPatientPhone(selectedContact.phone);
                    setEditPatientGlpiEntityId(selectedContact.glpiEntityId ?? null);
                    if (!isEditingPatient && onListGlpiEntities && glpiEntities.length === 0) {
                      setIsLoadingGlpiEntities(true);
                      onListGlpiEntities()
                        .then(setGlpiEntities)
                        .finally(() => setIsLoadingGlpiEntities(false));
                    }
                    setIsEditingPatient(!isEditingPatient);
                  }}
                  className="p-2.5 -m-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-full hover:bg-slate-900/5 dark:hover:bg-white/10 shrink-0"
                  title="Editar cadastro do paciente"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {isEditingPatient ? (
                <div className="space-y-2 pt-1">
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">Nome:</label>
                    <input
                      type="text"
                      value={editPatientName}
                      onChange={(e) => setEditPatientName(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-white/[0.04] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">CPF:</label>
                    <input
                      type="text"
                      value={editPatientCpf}
                      onChange={(e) => setEditPatientCpf(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-white/[0.04] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">Telefone (WhatsApp):</label>
                    <input
                      type="text"
                      value={editPatientPhone}
                      onChange={(e) => setEditPatientPhone(e.target.value)}
                      placeholder="Ex: 77999998888"
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-white/[0.04] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  {onUpdateContactGlpiEntity && (
                    <div>
                      <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">Empresa (GLPI):</label>
                      <select
                        value={editPatientGlpiEntityId ?? ""}
                        onChange={(e) => setEditPatientGlpiEntityId(e.target.value ? Number(e.target.value) : null)}
                        disabled={isLoadingGlpiEntities}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-white/[0.04] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-50"
                      >
                        <option value="">
                          {isLoadingGlpiEntities ? "Carregando…" : "Nenhuma (chamado cai na raiz)"}
                        </option>
                        {glpiEntities.map((entity) => (
                          <option key={entity.id} value={entity.id}>
                            {entity.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    onClick={handleSavePatientEdits}
                    disabled={isSavingPatientEdits || !editPatientName.trim()}
                    className="w-full py-2 bg-emerald-600 text-white font-semibold text-xs rounded-full mt-1 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSavingPatientEdits ? "Salvando..." : "Salvar Alterações"}
                  </button>
                </div>
              ) : (
                <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  {selectedContact.cpf && (
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">CPF:</span>
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">{selectedContact.cpf}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Origem:</span>
                    {onChangeAcquisition ? (
                      <select
                        value={selectedContact.acquisitionChannel ?? ""}
                        onChange={(e) => onChangeAcquisition(selectedContact.id, e.target.value || null)}
                        title={selectedContact.acquisitionDetail ? `Detectado: ${selectedContact.acquisitionDetail}` : undefined}
                        className="max-w-[150px] truncate rounded-full border-0 bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 px-2 py-0.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        <option value="">Não identificado</option>
                        {[...new Set([...ACQUISITION_CHANNELS, ...(selectedContact.acquisitionChannel ? [selectedContact.acquisitionChannel] : [])])].map((ch) => (
                          <option key={ch} value={ch}>{ch}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedContact.acquisitionChannel ?? "Não identificado"}</span>
                    )}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Bairro/Região:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedContact.neighborhood || 'Não informado'}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Card 1.5: Histórico de Consultas — dado já buscado por getChatContactHistory
                (ver chat-crm-app.tsx), só nunca tinha sido renderizado aqui. Separado em
                "Próximos Agendamentos" e "Histórico" (pedido original: são duas coisas
                distintas, não uma lista só ordenada por data mais recente). */}
            {selectedContact.consultationHistory.length > 0 && (() => {
              const upcoming = selectedContact.consultationHistory.filter((c) => c.isUpcoming);
              const past = selectedContact.consultationHistory.filter((c) => !c.isUpcoming);

              return (
                <div className="bg-white/80 dark:bg-white/[0.05] rounded-[1.25rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] p-4 space-y-3">
                  {upcoming.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" /> Próximos Agendamentos
                      </label>
                      <div className="space-y-1.5">{upcoming.map(renderConsultationRow)}</div>
                    </div>
                  )}
                  {past.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" /> Histórico
                      </label>
                      <div className="space-y-1.5">{past.map(renderConsultationRow)}</div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Card 2: Tags & Observações */}
            <div className="bg-white/80 dark:bg-white/[0.05] rounded-[1.25rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-slate-400" /> Tags do Paciente
                </label>
                {!isAddingTag && (
                  <button
                    onClick={() => setIsAddingTag(true)}
                    className="text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 text-xs font-semibold flex items-center gap-0.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {selectedContact.tags.length === 0 && !isAddingTag && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">Nenhuma tag ainda.</span>
                )}
                {selectedContact.tags.map((tag) => (
                  <span
                    key={tag}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${tagClasses(tag)}`}
                  >
                    {tag}
                    <button onClick={() => onRemoveTag(tag)} aria-label={`Remover tag ${tag}`} className="p-1 -m-1 hover:text-slate-900 dark:hover:text-white">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              {!selectedContact.tags.includes(NON_PATIENT_TAG) && (
                <button
                  type="button"
                  onClick={() => void onAddTag(NON_PATIENT_TAG)}
                  title="Parceiro, fornecedor, propaganda ou feedback: some do CRM e fica fora dos relatórios"
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 underline underline-offset-2 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Marcar como não é paciente
                </button>
              )}

              {isAddingTag && (
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    placeholder="Nova tag..."
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs rounded-full border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-white/[0.04] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                  <button
                    onClick={handleAddTag}
                    aria-label="Confirmar nova tag"
                    className="p-2 bg-emerald-600 text-white rounded-full hover:bg-emerald-700"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Card 3: Transferir Atendimento — combobox pesquisável em vez da lista
                aberta de botões (que, com muitos atendentes, empurrava o resto do
                CRM pra fora da tela) + confirmação em modal rápido. */}
            <div className="bg-white/80 dark:bg-white/[0.05] rounded-[1.25rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] p-4 space-y-2">
              <label className="text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-slate-400" /> Transferir Atendimento Para
              </label>
              {agents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Nenhum outro atendente disponível.</p>
              ) : (
                <Popover open={isTransferPopoverOpen} onOpenChange={setIsTransferPopoverOpen}>
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        className="w-full px-3.5 py-2 rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-white/[0.14]"
                      />
                    }
                  >
                    <span className="font-semibold truncate">{selectedContact.responsibleAgent}</span>
                    <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </PopoverTrigger>
                  <PopoverContent align="start" className="p-0 w-[--anchor-width]">
                    <Command>
                      <CommandInput placeholder="Buscar atendente..." />
                      <CommandList>
                        <CommandEmpty className="text-xs text-slate-500 dark:text-slate-400">Nenhum atendente encontrado.</CommandEmpty>
                        <CommandGroup>
                          {agents.map((agent) => {
                            const isCurrent = agent.name === selectedContact.responsibleAgent;
                            return (
                              <CommandItem
                                key={agent.id}
                                value={agent.name}
                                disabled={isCurrent}
                                onSelect={() => {
                                  setIsTransferPopoverOpen(false);
                                  setPendingTransferAgentId(agent.id);
                                }}
                                className="justify-between text-xs"
                              >
                                <span className={isCurrent ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-medium'}>
                                  {agent.name}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400">{isCurrent ? 'Atual' : agent.role}</span>
                              </CommandItem>
                            );
                          })}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              )}
            </div>


            {/* Card 4: Etapa do Atendimento (seleção única — só a etapa atual fica em destaque) */}
            <div className="bg-white/80 dark:bg-white/[0.05] rounded-[1.25rem] ring-1 ring-slate-900/5 dark:ring-white/[0.06] p-4 space-y-2.5">
              <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Etapa do Atendimento
              </label>
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Etapa do atendimento">
                {FUNNEL_STEPS.map((stage, idx) => {
                  const isActive = selectedContact.funnelStage === stage.id;
                  const needsConfirm = !isActive && Math.abs(idx - currentStageIndex) > 1;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => (needsConfirm ? setPendingFunnelStage(stage.id) : onUpdateFunnelStage(stage.id))}
                      className={`flex items-center justify-center gap-1.5 rounded-full border px-2.5 py-2 text-xs transition-colors ${
                        isActive
                          ? 'bg-emerald-600 border-emerald-600 text-white font-bold shadow-2xs'
                          : 'border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 text-slate-600 dark:text-slate-300 font-medium hover:text-emerald-700 dark:hover:text-emerald-400'
                      }`}
                    >
                      {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                      {stage.label}
                    </button>
                  );
                })}
              </div>
              {pendingFunnelStage && (
                <div className="rounded-2xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/90 dark:bg-amber-950/40 p-3 space-y-2">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    Pular direto para &quot;{FUNNEL_STEPS.find((s) => s.id === pendingFunnelStage)?.label}&quot;?
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateFunnelStage(pendingFunnelStage);
                        setPendingFunnelStage(null);
                      }}
                      className="flex-1 px-2 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingFunnelStage(null)}
                      className="flex-1 px-2 py-1.5 rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-white/[0.14]"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Modal de Respostas Rápidas: lista com editar/excluir + cadastro de nova */}
      <Dialog
        open={isNewQuickReplyModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setIsNewQuickReplyModalOpen(false);
            setEditingReplyId(null);
            setPendingDeleteReplyId(null);
          }
        }}
      >
        <DialogContent className="max-w-md rounded-2xl p-6" showCloseButton={false}>
          <DialogClose
            aria-label="Fechar"
            render={<button className="absolute top-2 right-2 size-11 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors" />}
          >
            <X className="w-5 h-5" />
          </DialogClose>
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              Respostas Rápidas
            </DialogTitle>
          </DialogHeader>

          {quickReplies.length > 0 && (
            <div className="mt-2 space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {quickReplies.map((reply) => {
                if (editingReplyId === reply.id) {
                  return (
                    <div key={reply.id} className="p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-2">
                      <input
                        type="text"
                        value={editShortcut}
                        onChange={(e) => setEditShortcut(e.target.value)}
                        placeholder="/atalho"
                        className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                      <textarea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        rows={3}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 resize-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingReplyId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isSavingEditedReply}
                          onClick={handleSaveEditedQuickReply}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg"
                        >
                          {isSavingEditedReply ? "Salvando..." : "Salvar"}
                        </button>
                      </div>
                    </div>
                  );
                }

                if (pendingDeleteReplyId === reply.id) {
                  return (
                    <div key={reply.id} className="p-2.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50/60 dark:bg-rose-950/30 space-y-1.5">
                      <p className="text-xs font-medium text-rose-800 dark:text-rose-300">
                        Excluir o atalho {reply.shortcut}?
                      </p>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteQuickReply(reply.id)}
                          className="flex-1 px-2 py-1.5 rounded-md bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                        >
                          Confirmar exclusão
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteReplyId(null)}
                          className="flex-1 px-2 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={reply.id}
                    className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{reply.shortcut}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{reply.content}</p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditingQuickReply(reply)}
                        aria-label={`Editar atalho ${reply.shortcut}`}
                        className="p-1.5 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteReplyId(reply.id)}
                        aria-label={`Excluir atalho ${reply.shortcut}`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSaveNewQuickReply} className="space-y-3 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Novo atalho</p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Atalho (ex: /horarios):</label>
                <input
                  type="text"
                  required
                  placeholder="/atalho"
                  value={newShortcut}
                  onChange={(e) => setNewShortcut(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 mt-1"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Texto da Resposta:</label>
                <textarea
                  required
                  rows={3}
                  placeholder="Escreva a resposta pré-definida..."
                  value={newShortcutContent}
                  onChange={(e) => setNewShortcutContent(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 mt-1 resize-none"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Variáveis trocadas ao usar o atalho:{' '}
                  {CANNED_VARIABLES.map((v) => (
                    <code key={v.key} title={v.label} className="mr-1.5">
                      {`{{${v.key}}}`}
                    </code>
                  ))}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="submit"
                disabled={isSavingQuickReply}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-xs rounded-lg shadow-sm"
              >
                {isSavingQuickReply ? "Salvando..." : "Cadastrar Atalho"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de Novo Contato (F2 — mesmo componente da tela de Contatos) */}
      {onCreateContact && (
        <NewContactDialog
          open={isNewContactModalOpen}
          onOpenChange={setIsNewContactModalOpen}
          clinics={availableClinics && availableClinics.length > 0 ? availableClinics : undefined}
          onCheckPhone={onCheckContactPhone ?? (async () => null)}
          onCreate={async (input) => {
            await onCreateContact(input.name, input.phone, input.clinicId, input.extra);
            toast.success("Contato cadastrado com sucesso!");
            setMobileView('chat');
          }}
          onOpenExisting={async (existing, input) => {
            if (existing.conversationId) onSelectContact(existing.conversationId);
            else await onCreateContact(existing.name, input.phone, input.clinicId);
            setMobileView('chat');
          }}
        />
      )}

      {/* Modal de Agendamento */}
      {selectedContact && (
        <ScheduleModal
          contact={selectedContact}
          isOpen={isScheduleModalOpen}
          onClose={() => {
            setIsScheduleModalOpen(false);
            setScheduleModalProcedureId(undefined);
          }}
          fetchProcedures={fetchProcedures}
          fetchDoctors={fetchDoctors}
          fetchConvenios={fetchConvenios}
          fetchAgenda={fetchAgenda}
          fetchPatients={fetchPatients}
          initialProcedureId={scheduleModalProcedureId}
          onConfirmSchedule={onScheduleConfirmed}
        />
      )}

      {/* Ficha completa do paciente (drawer) — aberta ao clicar no nome no cabeçalho */}
      {selectedContact && (
        <PatientRecordSheet
          contact={selectedContact}
          open={isPatientRecordOpen}
          onOpenChange={setIsPatientRecordOpen}
          onUpdatePatient={onUpdatePatient}
          onAddTag={onAddTag}
          onRemoveTag={onRemoveTag}
          onLoadMedia={onLoadContactMedia}
        />
      )}

            {/* Modal de confirmação rápida da transferência */}
            <Dialog open={pendingTransferAgentId !== null} onOpenChange={(open) => !open && setPendingTransferAgentId(null)}>
              <DialogContent className="max-w-xs rounded-2xl p-5" showCloseButton={false}>
                <DialogHeader>
                  <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Transferir para {agents.find((a) => a.id === pendingTransferAgentId)?.name}?
                  </DialogTitle>
                </DialogHeader>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPendingTransferAgentId(null)}
                    disabled={isTransferring}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isTransferring}
                    onClick={async () => {
                      const agent = agents.find((a) => a.id === pendingTransferAgentId);
                      if (!agent) return;
                      setIsTransferring(true);
                      try {
                        await onTransferAgent(agent.id, agent.name);
                        setPendingTransferAgentId(null);
                      } finally {
                        setIsTransferring(false);
                      }
                    }}
                    className="flex-1 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {isTransferring ? 'Transferindo...' : 'Confirmar'}
                  </button>
                </div>
              </DialogContent>
            </Dialog>

      <Dialog open={isShortcutsOpen} onOpenChange={setIsShortcutsOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Atalhos do Chat</DialogTitle>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
            {[
              ['↑ ↓  ou  k j', 'Conversa anterior / próxima da fila'],
              ['r', 'Responder (vai para a caixa de texto)'],
              ['n', 'Ir para a conversa mais urgente (fora a que está aberta)'],
              ['i', 'Escrever nota interna (o paciente não vê)'],
              ['Alt + A', 'Atribuir a conversa a mim'],
              ['Alt + E', 'Finalizar atendimento'],
              ['/', 'Buscar paciente, telefone ou conversa'],
              ['?', 'Mostrar estes atalhos'],
            ].map(([key, label]) => (
              <React.Fragment key={key}>
                <dt>
                  <kbd className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-700 dark:text-slate-200">{key}</kbd>
                </dt>
                <dd className="text-slate-600 dark:text-slate-300">{label}</dd>
              </React.Fragment>
            ))}
          </dl>
          <p className="text-xs text-slate-500 dark:text-slate-400">Os atalhos não funcionam enquanto você digita numa caixa de texto.</p>
          <label className="flex items-center gap-2 border-t border-slate-200 dark:border-slate-800 pt-3 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => toggleAutoAdvance(e.target.checked)}
              className="size-4 accent-emerald-600"
            />
            Ao finalizar, abrir a próxima conversa da fila
          </label>
        </DialogContent>
      </Dialog>

      {/* Modal de Motivo Obrigatório de Resolução */}
      {selectedContact && (
      <Dialog open={isFinishModalOpen} onOpenChange={(open) => !open && setIsFinishModalOpen(false)}>
        <DialogContent className="max-w-md rounded-2xl p-6" showCloseButton={false}>
          <DialogClose
            aria-label="Fechar"
            render={<button className="absolute top-2 right-2 size-11 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors" />}
          >
            <X className="w-5 h-5" />
          </DialogClose>
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Finalizar atendimento
            </DialogTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Já sugerimos o motivo mais provável para {displayName(selectedContact)} — confirme ou troque.
            </p>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <label id="finish-reason-label" className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                Motivo do encerramento
              </label>
              {(() => {
                // 3 motivos à vista (o sugerido + os mais comuns), o resto em "Outros
                // motivos…" — crítica 14/10/2026 (eram 9 opções de uma vez). Setas
                // movem a escolha (radiogroup de verdade, uma parada de Tab só).
                const common = [selectedReason, 'DUVIDA_ESCLARECIDA', 'AGENDAMENTO_CONCLUIDO', 'CONFIRMACAO_AGENDA'].filter(
                  (id, i, arr): id is string => !!id && arr.indexOf(id) === i
                ).slice(0, 3);
                // "Administrativo" sempre à vista: é um caso frequente (mensagem de médico ou da equipe).
                const shown = common.includes('ADMINISTRATIVO') ? common : [...common, 'ADMINISTRATIVO'];
                const visible = showAllReasons ? [...FINISH_REASONS, ...customFinishReasons] : FINISH_REASONS.filter((r) => shown.includes(r.id)).sort((x, y) => shown.indexOf(x.id) - shown.indexOf(y.id));
                const focusId = selectedReason && visible.some((r) => r.id === selectedReason) ? selectedReason : visible[0]?.id;
                return (
                  <>
                    <div
                      role="radiogroup"
                      aria-labelledby="finish-reason-label"
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                      onKeyDown={(e) => {
                        const delta = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
                        if (!delta) return;
                        e.preventDefault();
                        const idx = visible.findIndex((r) => r.id === focusId);
                        const next = visible[(idx + delta + visible.length) % visible.length];
                        setSelectedReason(next.id);
                        (e.currentTarget.querySelector(`[data-reason="${next.id}"]`) as HTMLElement | null)?.focus();
                      }}
                    >
                      {visible.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          data-reason={option.id}
                          aria-checked={selectedReason === option.id}
                          tabIndex={option.id === focusId ? 0 : -1}
                          onClick={() => setSelectedReason(option.id)}
                          className={`p-3 rounded-lg text-left text-sm font-semibold transition-colors border focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
                            selectedReason === option.id
                              ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-200"
                              : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                          }`}
                        >
                          {option.label}
                          {option.negative && <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">sem conversão</span>}
                        </button>
                      ))}
                    </div>
                    {!showAllReasons && (
                      <button
                        type="button"
                        onClick={() => setShowAllReasons(true)}
                        className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 underline underline-offset-2"
                      >
                        Outros motivos…
                      </button>
                    )}
                  </>
                );
              })()}
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Observação para a equipe (opcional)
              </label>
              <textarea
                rows={2}
                value={finishNotes}
                onChange={(e) => setFinishNotes(e.target.value)}
                placeholder="Ex: Paciente agendou consulta para a próxima semana..."
                className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            {closingSetting?.enabled && (
              <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                  checked={sendClosing}
                  onChange={(e) => setSendClosing(e.target.checked)}
                />
                <span className="min-w-0">
                  <span className="block font-semibold text-slate-800 dark:text-slate-200">Enviar despedida ao paciente</span>
                  <span className="mt-0.5 block whitespace-pre-line text-slate-500 dark:text-slate-400 line-clamp-3">{closingSetting.text}</span>
                  <span className="mt-0.5 block text-slate-400 dark:text-slate-500">
                    Não sai se o paciente não respondeu, se passou de 24 h ou se você já mandou a despedida.
                  </span>
                </span>
              </label>
            )}

            <div className="flex flex-col items-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {!selectedReason && (
                <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                  Selecione o motivo do encerramento acima para continuar.
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsFinishModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!selectedReason || isFinishingAttendance}
                onClick={async () => {
                  if (!selectedReason || isFinishingAttendance) return;
                  setIsFinishingAttendance(true);
                  // Próximo da fila (a de cima que não é esta) — abre sozinho ao finalizar,
                  // a menos que a atendente tenha desligado (preferência deste navegador).
                  const nextInQueue = autoAdvance ? filteredContacts.find((c) => c.id !== selectedContact?.id) : undefined;
                  try {
                    await onFinishAttendance({ reason: selectedReason, notes: finishNotes, sendClosing });
                    setIsFinishModalOpen(false);
                    if (nextInQueue) {
                      handleSelectContactMobile(nextInQueue.id);
                      toast(`Abrindo a próxima: ${displayName(nextInQueue)}`, {
                        description: 'Pra não avançar sozinho, desligue no diálogo de atalhos (?).',
                      });
                    }
                    setSelectedReason(null);
                    setFinishNotes("");
                    setInputText("");
                  } catch (error) {
                    // Bug real relatado por atendente: sem isso, uma falha aqui (ex:
                    // sessão expirada, erro de rede) deixava o modal travado sem
                    // nenhum aviso — nem sucesso nem erro, parecia que o botão não
                    // fazia nada.
                    toast.error(error instanceof Error ? error.message : "Não foi possível finalizar o atendimento. Tente novamente.");
                  } finally {
                    setIsFinishingAttendance(false);
                  }
                }}
                className={`px-5 py-2.5 font-semibold text-xs rounded-lg shadow-sm transition-all ${
                  !selectedReason || isFinishingAttendance
                    ? "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 motion-reduce:active:scale-100"
                }`}
              >
                {isFinishingAttendance ? "Finalizando…" : "Finalizar"}
              </button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      )}
    </div>
    </div>
  );
};
