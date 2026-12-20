"use client";

import React, { useRef, useState } from 'react';
import { Message } from '@/types/chat-crm';
import {
  Play,
  Pause,
  CheckCheck,
  FileText,
  FileSpreadsheet,
  FileArchive,
  Copy,
  Check,
  Download,
  ZoomIn,
  X,
  Image as ImageIcon,
  Clock,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Ban,
  Pencil,
  CornerUpLeft,
  IdCard,
  SmilePlus,
  Star,
  Forward,
  Trash2,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { mentionsInvoiceRequest, type InvoiceData } from '@/lib/chat-messages';
import type { DocumentReviewData } from '@/lib/documents/document-validator';
import { DocumentReviewCard } from '@/components/chat/document-review-card';
import { confirmar } from "@/lib/perguntar";

/** Subconjunto rápido de emojis pra reação — mesmo espírito da barra rápida do
 * WhatsApp (não é o picker completo do composer, ver COMPOSER_EMOJIS em inbox-layout.tsx). */
const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

interface MessageBubbleProps {
  message: Message;
  /** Reenvia essa mensagem (só relevante quando deliveryStatus === 'failed'). */
  onRetry?: () => void;
  /** Manda um texto pedindo pro paciente reenviar o arquivo (só relevante quando mediaDownloadFailed). */
  onRequestResend?: () => void;
  /** Edita o texto já enviado (só relevante quando message.canEdit). */
  onEditMessage?: (messageId: string, newText: string) => Promise<{ success: boolean; error?: string }>;
  /** Apagar para todos (só vem quando message.canDelete). */
  onDelete?: () => void;
  /** Transcreve um áudio sob demanda (só relevante pra message.type === 'audio'). */
  onTranscribeAudio?: (messageId: string) => Promise<{ success: boolean; transcription?: string; error?: string }>;
  /** Extrai dados de nota fiscal sob demanda (só relevante quando mentionsInvoiceRequest(message.text)). */
  onExtractInvoiceData?: (messageId: string) => Promise<{ success: boolean; data?: InvoiceData; error?: string }>;
  /** Analisa um documento médico anexado (foto) sob demanda — só relevante em anexo de imagem do paciente. */
  onProcessDocument?: (messageId: string) => Promise<{ success: boolean; data?: DocumentReviewData; error?: string }>;
  /** Abre o modal de agendamento, opcionalmente pré-selecionando um procedimento (vindo do DocumentReviewCard). */
  onOpenScheduleWithProcedure?: (clinicProcedureId?: string) => void;
  /** Fixa esta mensagem como "respondendo a" no composer (botão "Responder" no hover). */
  onReply?: () => void;
  /** Reage (ou remove a reação) com um emoji — sincroniza de verdade com o WhatsApp. */
  onReact?: (emoji: string) => void;
  /** Marca/desmarca como favorita — só organização interna, nunca sincroniza. */
  onToggleStar?: () => void;
  /** Reencaminha essa mensagem pra outra conversa da mesma clínica (sem selo nativo). */
  onForward?: (targetConversationId: string) => void;
  /** Busca conversas-destino pra encaminhar (mesma clínica, exclui a atual). */
  onSearchForwardTargets?: (query: string) => Promise<{ conversationId: string; name: string; phone: string }[]>;
}

/** Bloco compacto no topo do balão mostrando a mensagem citada — mesmo visual pro
 * balão recebido/enviado e pra barra de preview do composer (ver ReplyPreviewBar
 * em inbox-layout.tsx). Clicar não faz scroll-to-message nesta fase. */
const QuotedMessagePreview: React.FC<{ quoted: NonNullable<Message['quotedMessage']> }> = ({ quoted }) => (
  <div className="mb-1.5 rounded-lg border-l-[3px] border-emerald-500 bg-black/5 dark:bg-white/5 px-2.5 py-1.5">
    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
      {quoted.sender === 'agent' ? 'Você' : quoted.senderName || 'Contato'}
    </p>
    <p className="truncate text-xs text-slate-500 dark:text-slate-400 italic">
      {quoted.deleted ? 'Mensagem apagada' : quoted.text || '📎 Mídia'}
    </p>
  </div>
);

/** Botões de hover do balão (responder/reagir/favoritar) — mesmo grupo em todos os
 * tipos de mensagem (texto/áudio/anexo/contato), por isso extraído uma vez só. */
/** Botão de encaminhar com o próprio picker de conversa-destino — busca com debounce
 * simples (mesmo padrão do picker de "Compartilhar contato" em inbox-layout.tsx). */
const ForwardButton: React.FC<{
  onForward: (targetConversationId: string) => void;
  onSearchForwardTargets: (query: string) => Promise<{ conversationId: string; name: string; phone: string }[]>;
}> = ({ onForward, onSearchForwardTargets }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ conversationId: string; name: string; phone: string }[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  React.useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        setResults(await onSearchForwardTargets(query));
      } finally {
        setIsSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [isOpen, query, onSearchForwardTargets]);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label="Encaminhar"
            title="Encaminhar"
            className="p-1.5 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400"
          />
        }
      >
        <Forward className="w-3.5 h-3.5" />
      </PopoverTrigger>
      <PopoverContent align="center" className="p-0 w-64">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Encaminhar para..." value={query} onValueChange={setQuery} />
          <CommandList>
            {isSearching ? (
              <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">Buscando...</p>
            ) : results.length === 0 ? (
              <CommandEmpty className="text-xs text-slate-500 dark:text-slate-400">Nenhuma conversa encontrada.</CommandEmpty>
            ) : (
              <CommandGroup>
                {results.map((r) => (
                  <CommandItem
                    key={r.conversationId}
                    value={r.conversationId}
                    onSelect={() => {
                      onForward(r.conversationId);
                      setIsOpen(false);
                    }}
                    className="justify-between text-xs"
                  >
                    <span className="font-medium truncate">{r.name}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">{r.phone}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

const HoverActionButtons: React.FC<{
  isAgent: boolean;
  onReply?: () => void;
  onReact?: (emoji: string) => void;
  onToggleStar?: () => void;
  onForward?: (targetConversationId: string) => void;
  onSearchForwardTargets?: (query: string) => Promise<{ conversationId: string; name: string; phone: string }[]>;
  starred?: boolean;
  currentReaction?: string;
  onDelete?: () => void;
  /** Mensagem da API oficial: no lugar de editar/apagar, um cadeado que explica o porquê. */
  lockedReason?: string;
}> = ({ isAgent, onReply, onReact, onToggleStar, onForward, onSearchForwardTargets, starred, currentReaction, onDelete, lockedReason }) => {
  const [isReactionOpen, setIsReactionOpen] = useState(false);
  if (!onReply && !onReact && !onToggleStar && !onForward && !onDelete && !lockedReason) return null;
  return (
    <div
      className={`self-center flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity ${isAgent ? 'order-first mr-1' : 'order-last ml-1'}`}
    >
      {onReact && (
        <Popover open={isReactionOpen} onOpenChange={setIsReactionOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Reagir"
                title="Reagir"
                className="p-1.5 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400"
              />
            }
          >
            <SmilePlus className="w-3.5 h-3.5" />
          </PopoverTrigger>
          <PopoverContent align="center" className="p-1.5 w-auto">
            <div className="flex items-center gap-1">
              {QUICK_REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onReact(emoji);
                    setIsReactionOpen(false);
                  }}
                  className={`w-7 h-7 flex items-center justify-center text-base rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
                    currentReaction === emoji ? 'bg-emerald-100 dark:bg-emerald-950/60' : ''
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
      {onToggleStar && (
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={starred ? 'Desmarcar favorita' : 'Marcar como favorita'}
          title={starred ? 'Desmarcar favorita' : 'Marcar como favorita'}
          className="p-1.5 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400"
        >
          <Star className={`w-3.5 h-3.5 ${starred ? 'fill-amber-400 text-amber-400' : ''}`} />
        </button>
      )}
      {onForward && onSearchForwardTargets && (
        <ForwardButton onForward={onForward} onSearchForwardTargets={onSearchForwardTargets} />
      )}
      {onReply && (
        <button
          type="button"
          onClick={onReply}
          aria-label="Responder"
          title="Responder"
          className="p-1.5 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400"
        >
          <CornerUpLeft className="w-3.5 h-3.5" />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={async () => {
            if (await confirmar({ titulo: "Apagar esta mensagem para todos?", texto: 'O paciente verá "Mensagem apagada".', acao: "Apagar", perigo: true })) onDelete();
          }}
          aria-label="Apagar para todos"
          title="Apagar para todos"
          className="p-1.5 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
      {lockedReason && (
        <button
          type="button"
          onClick={() => toast.info(lockedReason, { duration: 8000 })}
          aria-label="Por que não dá para editar ou apagar"
          title={lockedReason}
          className="p-1.5 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400"
        >
          <Lock className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

/** Selo com o(s) emoji(s) de reação — paciente e/ou atendente podem ter reagido
 * ao mesmo tempo (não é grupo, então no máximo 2 reatores por mensagem). */
const ReactionBadge: React.FC<{ contactReaction?: string; agentReaction?: string }> = ({ contactReaction, agentReaction }) => {
  if (!contactReaction && !agentReaction) return null;
  return (
    <span
      className="inline-flex items-center gap-0.5 mt-1 px-1.5 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm text-xs"
      title={[contactReaction && 'Paciente reagiu', agentReaction && 'Você reagiu'].filter(Boolean).join(' • ')}
    >
      {contactReaction}
      {agentReaction}
    </span>
  );
};

const INVOICE_FIELD_LABELS: Record<keyof InvoiceData, string> = {
  cpf: 'CPF',
  endereco: 'Endereço',
  dependentes: 'Dependentes',
  valor: 'Valor',
};

/** Ícone + cor por tipo de arquivo — em vez de um FileText genérico pra qualquer
 * anexo, ajuda a reconhecer o tipo (PDF, planilha, compactado) sem precisar abrir. */
function getAttachmentTypeStyle(mimeType?: string, fileName?: string) {
  const ext = fileName?.split('.').pop()?.toLowerCase();
  if (mimeType === 'application/pdf' || ext === 'pdf') {
    return { Icon: FileText, classes: 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400' };
  }
  if (mimeType?.includes('spreadsheet') || mimeType?.includes('excel') || ['xls', 'xlsx', 'csv'].includes(ext || '')) {
    return { Icon: FileSpreadsheet, classes: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400' };
  }
  if (mimeType?.includes('word') || ['doc', 'docx'].includes(ext || '')) {
    return { Icon: FileText, classes: 'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400' };
  }
  if (mimeType?.includes('zip') || mimeType?.includes('compressed') || ['zip', 'rar', '7z'].includes(ext || '')) {
    return { Icon: FileArchive, classes: 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400' };
  }
  return { Icon: FileText, classes: 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300' };
}

/** Aviso + botão de reenviar pra mensagens que falharam ao sair — sem isso o
 * atendente só via um ícone vermelho sem explicação nem como corrigir. */
const FailedSendNotice: React.FC<{ onRetry?: () => void }> = ({ onRetry }) => (
  <div className="mt-1 flex items-center justify-end gap-1.5 text-xs font-semibold text-red-500">
    <span>Falha ao enviar.</span>
    {onRetry && (
      <button onClick={onRetry} className="underline decoration-red-500/70 hover:text-red-600" type="button">
        Reenviar
      </button>
    )}
  </div>
);

/** Tiques de status real de entrega (WhatsApp): relógio (pendente), 1 tique (enviado),
 * 2 tiques cinza (entregue), 2 tiques azuis (lido), alerta (falhou). */
const MessageStatusTicks: React.FC<{ status?: Message['deliveryStatus'] }> = ({ status }) => {
  // aria-label existe porque "entregue" e "lida" só se diferenciam pela cor do
  // ícone (verde vs. azul, mesmo CheckCheck) — sem texto, fica invisível pra
  // leitor de tela e difícil de distinguir por daltonismo.
  if (status === 'failed') return <AlertCircle className="w-3.5 h-3.5 text-red-500" aria-label="Falha ao enviar" />;
  if (status === 'read') return <CheckCheck className="w-3.5 h-3.5 text-sky-500" aria-label="Lida pelo paciente" />;
  if (status === 'delivered') return <CheckCheck className="w-3.5 h-3.5 text-slate-400" aria-label="Entregue" />;
  if (status === 'sent') return <Check className="w-3.5 h-3.5 text-slate-400" aria-label="Enviada" />;
  return <Clock className="w-3 h-3 text-slate-400" aria-label="Enviando..." />;
};

export const MessageBubble: React.FC<MessageBubbleProps> = ({ message, onRetry, onRequestResend, onEditMessage, onDelete, onTranscribeAudio, onExtractInvoiceData, onProcessDocument, onOpenScheduleWithProcedure, onReply, onReact, onToggleStar, onForward, onSearchForwardTargets }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [loadedDuration, setLoadedDuration] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<'1x' | '1.5x' | '2x'>('1x');
  const [copied, setCopied] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.text ?? '');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [transcription, setTranscription] = useState(message.transcription ?? '');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [invoiceData, setInvoiceData] = useState<InvoiceData | undefined>(message.extractedInvoiceData);
  const [isExtractingInvoiceData, setIsExtractingInvoiceData] = useState(false);
  const [documentData, setDocumentData] = useState<DocumentReviewData | undefined>(message.extractedDocumentData);
  const [isProcessingDocument, setIsProcessingDocument] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  async function handleProcessDocument() {
    if (!onProcessDocument || isProcessingDocument) return;
    setIsProcessingDocument(true);
    try {
      const result = await onProcessDocument(message.id);
      if (result.success && result.data) {
        setDocumentData(result.data);
      } else {
        toast.error(result.error || 'Não foi possível analisar esse documento.');
      }
    } finally {
      setIsProcessingDocument(false);
    }
  }

  async function handleExtractInvoiceData() {
    if (!onExtractInvoiceData || isExtractingInvoiceData) return;
    setIsExtractingInvoiceData(true);
    try {
      const result = await onExtractInvoiceData(message.id);
      if (result.success && result.data) {
        setInvoiceData(result.data);
      } else {
        toast.error(result.error || 'Não foi possível extrair os dados dessa mensagem.');
      }
    } finally {
      setIsExtractingInvoiceData(false);
    }
  }

  async function handleTranscribeAudio() {
    if (!onTranscribeAudio || isTranscribing) return;
    setIsTranscribing(true);
    try {
      const result = await onTranscribeAudio(message.id);
      if (result.success && result.transcription) {
        setTranscription(result.transcription);
      } else {
        toast.error(result.error || 'Não foi possível transcrever esse áudio.');
      }
    } finally {
      setIsTranscribing(false);
    }
  }

  async function handleSaveEdit() {
    if (!onEditMessage) return;
    const trimmed = editText.trim();
    if (!trimmed) {
      toast.error('A mensagem não pode ficar vazia.');
      return;
    }
    setIsSavingEdit(true);
    try {
      const result = await onEditMessage(message.id, trimmed);
      if (result.success) {
        setIsEditing(false);
      } else {
        toast.error(result.error || 'Não foi possível editar a mensagem.');
      }
    } finally {
      setIsSavingEdit(false);
    }
  }

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Texto copiado para a área de transferência!');
    setTimeout(() => setCopied(false), 2000);
  };

  const speedValues: Record<'1x' | '1.5x' | '2x', number> = { '1x': 1, '1.5x': 1.5, '2x': 2 };

  const cycleSpeed = () => {
    const next = playbackSpeed === '1x' ? '1.5x' : playbackSpeed === '1.5x' ? '2x' : '1x';
    setPlaybackSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = speedValues[next];
  };

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play();
    } else {
      audio.pause();
    }
  };

  // 1. Nota Interna — pill neutro e centralizado (estilo timeline Slack/Telegram),
  // não mais um cartão amarelo grande: numa conversa com várias transições de
  // status/transferência, os cartões dominavam visualmente a tela. O texto da
  // nota já costuma trazer seu próprio emoji (🏁 finalizado, 🔄 remarcação, ✅
  // confirmação) — por isso nenhum ícone fixo aqui, só o texto.
  if (message.type === 'internal_note') {
    return (
      <div
        className="group flex items-center justify-center my-3 w-full px-4 animate-in fade-in duration-200"
        data-od-id={`internal-note-${message.id}`}
      >
        <div className="inline-flex max-w-xl items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span className="truncate" title={message.text}>
            {message.text}
          </span>
          {message.senderName && <span className="shrink-0 text-slate-400 dark:text-slate-500">• {message.senderName}</span>}
          <span className="shrink-0 text-slate-400 dark:text-slate-500">• {message.timestamp}</span>
          <button
            onClick={() => message.text && handleCopyText(message.text)}
            aria-label="Copiar nota"
            className="shrink-0 opacity-0 group-hover:opacity-100 -m-1 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 transition-opacity rounded"
            title="Copiar nota"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
      </div>
    );
  }

  const isAgent = message.sender === 'agent';

  // Legenda "Mensagem apagada" pra qualquer tipo (texto/áudio/anexo) — o conteúdo
  // original continua visível (tachado no texto), só acrescenta o aviso de que o
  // paciente/atendente apagou essa mensagem no WhatsApp (evento messages.delete).
  const DeletedBadge = () => (
    <div
      className={`flex items-center gap-1 mb-1.5 text-xs font-semibold ${
        isAgent ? 'text-emerald-100/80' : 'text-rose-500 dark:text-rose-400'
      }`}
    >
      <Ban className="w-3 h-3 shrink-0" />
      <span>Mensagem apagada</span>
    </div>
  );

  // 1.1 Badge discreto de mídia que falhou ao baixar (não polui o histórico como bolha normal)
  if (message.mediaDownloadFailed) {
    return (
      <div className="flex justify-center my-2 w-full px-2 sm:px-4" data-od-id={`media-failed-${message.id}`}>
        <div className="inline-flex max-w-md items-center gap-2 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 pl-3 pr-1.5 py-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="truncate text-xs text-amber-800 dark:text-amber-300" title={message.text}>
            {message.text}
          </span>
          {onRequestResend && (
            <button
              type="button"
              onClick={onRequestResend}
              className="shrink-0 rounded-full bg-amber-100 dark:bg-amber-900/60 hover:bg-amber-200 dark:hover:bg-amber-800 px-2.5 py-1 text-xs font-bold text-amber-900 dark:text-amber-200 transition-colors"
            >
              Solicitar reenvio
            </button>
          )}
        </div>
      </div>
    );
  }

  // 1.2 Aviso compacto de mensagem automática do sistema (ex: confirmação de agendamento)
  if (message.isSystemNotice) {
    return (
      <div className="flex justify-center my-2 w-full px-2 sm:px-4" data-od-id={`system-notice-${message.id}`}>
        <div className="flex max-w-xs sm:max-w-sm items-start gap-2 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2">
          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-snug font-medium text-emerald-800 dark:text-emerald-300">{message.text}</p>
            <div className="mt-0.5 flex items-center gap-1 text-xs text-emerald-700/70 dark:text-emerald-400/70 font-mono">
              {isAgent && message.senderName && <span className="truncate max-w-[10rem]" title="Quem enviou (só a equipe vê)">{message.senderName === "Enviada pelo celular" ? "pelo celular" : message.senderName.split(" ")[0]} ·</span>}
              <span>{message.timestamp}</span>
              {isAgent && <MessageStatusTicks status={message.deliveryStatus} />}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Balão de Áudio
  if (message.type === 'audio') {
    const defaultWaveform = [30, 45, 80, 60, 40, 75, 90, 65, 35, 50, 70, 85, 40, 60, 95, 80, 55, 30, 45, 60];
    const waveform = message.audioWaveform || defaultWaveform;
    const hasRealAudio = Boolean(message.mediaUrl);

    return (
      <div
        className={`flex w-full mb-3 group animate-in fade-in slide-in-from-bottom-1 duration-150 ${isAgent ? 'justify-end' : 'justify-start'}`}
        data-od-id={`audio-msg-${message.id}`}
      >
        <HoverActionButtons
          isAgent={isAgent}
          onReply={onReply}
          onReact={onReact}
          onToggleStar={onToggleStar}
          onForward={onForward}
          onSearchForwardTargets={onSearchForwardTargets}
          starred={message.starred}
          currentReaction={message.agentReaction}
          onDelete={onDelete}
          lockedReason={message.editLockedReason}
        />
        <div
          className={`max-w-md w-72 sm:w-80 rounded-2xl p-3 sm:p-3.5 shadow-sm transition-all ${
            isAgent
              ? 'bg-[#dff5ec] dark:bg-emerald-900/50 text-slate-900 dark:text-slate-50 rounded-br-md'
              : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 rounded-bl-md'
          }`}
        >
          {message.deleted && <DeletedBadge />}
          {message.quotedMessage && <QuotedMessagePreview quoted={message.quotedMessage} />}
          {hasRealAudio && (
            <audio
              ref={audioRef}
              src={message.mediaUrl}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setLoadedDuration(`${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, "0")}`);
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => {
                setIsPlaying(false);
                setProgress(0);
              }}
              onTimeUpdate={(e) => {
                const audio = e.currentTarget;
                if (audio.duration) setProgress(audio.currentTime / audio.duration);
              }}
              className="hidden"
            />
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={togglePlayback}
              disabled={!hasRealAudio}
              className="w-10 h-10 rounded-full flex items-center justify-center transition-transform active:scale-95 shrink-0 shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed bg-emerald-600 hover:bg-emerald-500 text-white"
              title={!hasRealAudio ? 'Áudio indisponível' : isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current animate-pulse" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>

            <div className="flex-1 flex flex-col justify-center gap-1.5">
              <div className="flex items-center gap-1 h-7">
                {waveform.map((height, idx) => {
                  const active = idx < waveform.length * progress;
                  return (
                    <div
                      key={idx}
                      className={`w-1 rounded-full transition-all duration-200 ${
                        active ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                      style={{ height: `${Math.max(16, height * 0.28)}px` }}
                    />
                  );
                })}
              </div>

              <div className="flex justify-between items-center text-xs opacity-85 font-mono">
                <div className="flex items-center gap-2">
                  <span>{(message.audioDuration && message.audioDuration !== '0:00' ? message.audioDuration : loadedDuration) || '--:--'}</span>
                  {/* Seletor de Velocidade */}
                  <button
                    onClick={cycleSpeed}
                    disabled={!hasRealAudio}
                    className="px-1.5 py-0.5 rounded font-mono font-extrabold text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200"
                    title="Alternar velocidade de reprodução (1x, 1.5x, 2x)"
                  >
                    {playbackSpeed}
                  </button>
                </div>

                <span className="flex items-center gap-1">
                  {isAgent && message.senderName && <span className="truncate max-w-[10rem]" title="Quem enviou (só a equipe vê)">{message.senderName === "Enviada pelo celular" ? "pelo celular" : message.senderName.split(" ")[0]} ·</span>}
                  {message.timestamp}
                  {isAgent && <MessageStatusTicks status={message.deliveryStatus} />}
                </span>
              </div>
              <ReactionBadge contactReaction={message.contactReaction} agentReaction={message.agentReaction} />
            </div>
          </div>

          {/* Transcrição sob demanda — botão manual, nunca automático (custa
              uma chamada de IA por clique). Ver onTranscribeAudio. */}
          {transcription ? (
            <p className="mt-2.5 pt-2.5 border-t border-black/5 dark:border-white/10 text-xs italic text-slate-600 dark:text-slate-300 leading-relaxed">
              📝 {transcription}
            </p>
          ) : (
            onTranscribeAudio &&
            hasRealAudio && (
              <button
                type="button"
                onClick={handleTranscribeAudio}
                disabled={isTranscribing}
                className="mt-2.5 pt-2.5 border-t border-black/5 dark:border-white/10 w-full text-left text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:opacity-60 flex items-center gap-1"
              >
                <FileText className="w-3 h-3" />
                {isTranscribing ? 'Transcrevendo...' : 'Transcrever áudio (IA)'}
              </button>
            )
          )}
        </div>
      </div>
    );
  }

  // 3. Balão de Anexo / Imagem / Documento
  if (message.type === 'attachment') {
    const isImage = Boolean(message.mimeType?.startsWith('image/'));
    const fileName = message.attachmentName || (isImage ? 'imagem.jpg' : 'documento');
    const fileSize = message.attachmentSize || '';
    const hasRealFile = Boolean(message.mediaUrl);
    const { Icon: FileTypeIcon, classes: fileTypeClasses } = getAttachmentTypeStyle(message.mimeType, fileName);

    return (
      <>
        <div
          className={`flex w-full mb-3 group animate-in fade-in slide-in-from-bottom-1 duration-150 ${isAgent ? 'justify-end' : 'justify-start'}`}
          data-od-id={`attachment-msg-${message.id}`}
        >
          <HoverActionButtons
            isAgent={isAgent}
            onReply={onReply}
            onReact={onReact}
            onToggleStar={onToggleStar}
            onForward={onForward}
            onSearchForwardTargets={onSearchForwardTargets}
            starred={message.starred}
            currentReaction={message.agentReaction}
            onDelete={onDelete}
            lockedReason={message.editLockedReason}
          />
          <div
            className={`max-w-md rounded-2xl p-3.5 shadow-sm transition-all ${hasRealFile ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'} ${
              isAgent
                ? 'bg-[#dff5ec] dark:bg-emerald-900/50 text-slate-900 dark:text-slate-50 rounded-br-md'
                : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 rounded-bl-md'
            }`}
            onClick={() => hasRealFile && setIsLightboxOpen(true)}
          >
            {message.deleted && <DeletedBadge />}
            {message.quotedMessage && <QuotedMessagePreview quoted={message.quotedMessage} />}
            {isImage && hasRealFile ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={message.mediaUrl}
                alt={fileName}
                className="mb-2 max-h-64 w-full rounded-xl object-cover"
              />
            ) : (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/5 dark:bg-white/5 mb-2 border border-black/5 dark:border-white/10 hover:bg-black/10 transition-colors">
                <div className={`p-2 rounded-lg ${fileTypeClasses}`}>
                  <FileTypeIcon className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold truncate">{fileName}</p>
                  <p className="text-xs opacity-80 font-mono">
                    {fileSize || (hasRealFile ? '' : 'Anexo indisponível')}
                  </p>
                </div>
                {hasRealFile && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <a
                      href={message.mediaUrl}
                      download={fileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      aria-label="Baixar arquivo"
                      title="Baixar arquivo"
                      className="p-1.5 rounded-lg transition-colors hover:bg-slate-200 dark:hover:bg-slate-600"
                    >
                      <Download className="w-4 h-4 opacity-90" />
                    </a>
                    <ZoomIn className="w-4 h-4 opacity-75" />
                  </div>
                )}
              </div>
            )}
            {message.text && <p className="text-xs sm:text-sm mb-1 leading-relaxed">{message.text}</p>}

            {/* Análise de documento médico — sob demanda, só em foto enviada pelo
                paciente. Mesmo padrão de custo das outras análises de IA no balão
                (transcrever áudio, extrair nota fiscal): nunca roda automático. */}
            {!isAgent && !message.deleted && isImage && hasRealFile && (onProcessDocument || documentData) && (
              <div onClick={(e) => e.stopPropagation()}>
                {documentData ? (
                  <DocumentReviewCard
                    data={documentData}
                    onOpenSchedule={(clinicProcedureId) => onOpenScheduleWithProcedure?.(clinicProcedureId)}
                  />
                ) : (
                  onProcessDocument && (
                    <div className="mt-2.5 pt-2.5 border-t border-black/5 dark:border-white/10">
                      <button
                        type="button"
                        onClick={handleProcessDocument}
                        disabled={isProcessingDocument}
                        className="w-full text-left text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:opacity-60 flex items-center gap-1"
                      >
                        <FileText className="w-3 h-3" />
                        {isProcessingDocument ? 'Analisando...' : 'Analisar Documento (IA)'}
                      </button>
                    </div>
                  )
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-1 text-xs text-slate-600 dark:text-slate-400 mt-1">
              {isAgent && message.senderName && <span className="truncate max-w-[10rem]" title="Quem enviou (só a equipe vê)">{message.senderName === "Enviada pelo celular" ? "pelo celular" : message.senderName.split(" ")[0]} ·</span>}
              <span>{message.timestamp}</span>
              {isAgent && <MessageStatusTicks status={message.deliveryStatus} />}
            </div>
            <div className="flex justify-end">
              <ReactionBadge contactReaction={message.contactReaction} agentReaction={message.agentReaction} />
            </div>
            {isAgent && message.deliveryStatus === 'failed' && <FailedSendNotice onRetry={onRetry} />}
          </div>
        </div>

        {/* Lightbox Visualizador de Mídias e Pedidos Médicos */}
        <Dialog open={isLightboxOpen && hasRealFile} onOpenChange={(open) => !open && setIsLightboxOpen(false)}>
          <DialogContent className="max-w-2xl rounded-3xl p-6" showCloseButton={false}>
            <DialogClose
              aria-label="Fechar"
              render={<button className="absolute top-2 right-2 size-11 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors" />}
            >
              <X className="w-5 h-5" />
            </DialogClose>
            <DialogHeader>
              <DialogTitle className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <FileText className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                {fileName}
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 mt-2">
              {/* Preview Container */}
              {isImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={message.mediaUrl} alt={fileName} className="max-h-[60vh] w-full rounded-2xl object-contain" />
              ) : (
                <div className="flex flex-col items-center justify-center p-8 bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
                  <ImageIcon className="w-16 h-16 text-teal-500" />
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{fileName}</p>
                  {fileSize && <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">{fileSize}</span>}
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-2">
                {!isImage && (
                  // Sem o atributo "download": deixa o navegador abrir o PDF no
                  // visualizador nativo dele em vez de forçar baixar o arquivo
                  // (o "download" é ignorado de formas inconsistentes em URL
                  // cross-origin — em vários navegadores/celulares simplesmente
                  // não abria nada, então o botão de baixar era a única opção).
                  <a
                    href={message.mediaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 h-10 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl shadow-2xs"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Abrir Documento</span>
                  </a>
                )}
                <a
                  href={message.mediaUrl}
                  download={fileName}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl shadow-2xs"
                >
                  <Download className="w-4 h-4" />
                  <span>Baixar Arquivo</span>
                </a>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  // 3.5 Balão de Cartão de Contato (vCard nativo) — só informativo, sem player/download.
  if (message.type === 'contact') {
    const [contactName, contactPhone] = (message.text ?? '').split(' — ');
    return (
      <div
        className={`flex w-full mb-3 group animate-in fade-in slide-in-from-bottom-1 duration-150 ${isAgent ? 'justify-end' : 'justify-start'}`}
        data-od-id={`contact-msg-${message.id}`}
      >
        <HoverActionButtons
          isAgent={isAgent}
          onReply={onReply}
          onReact={onReact}
          onToggleStar={onToggleStar}
          onForward={onForward}
          onSearchForwardTargets={onSearchForwardTargets}
          starred={message.starred}
          currentReaction={message.agentReaction}
          onDelete={onDelete}
          lockedReason={message.editLockedReason}
        />
        <div
          className={`max-w-md rounded-2xl p-3.5 shadow-sm ${
            isAgent
              ? 'bg-[#dff5ec] dark:bg-emerald-900/50 text-slate-900 dark:text-slate-50 rounded-br-md'
              : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 rounded-bl-md'
          }`}
        >
          {message.deleted && <DeletedBadge />}
          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/10">
            <div className="p-2 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
              <IdCard className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate">{contactName || 'Contato'}</p>
              {contactPhone && <p className="text-xs opacity-80 font-mono">{contactPhone}</p>}
            </div>
          </div>
          <div className="flex items-center justify-end gap-1 text-xs text-slate-600 dark:text-slate-400 mt-1.5">
            <span>{message.timestamp}</span>
            {isAgent && <MessageStatusTicks status={message.deliveryStatus} />}
          </div>
          <div className="flex justify-end">
            <ReactionBadge contactReaction={message.contactReaction} agentReaction={message.agentReaction} />
          </div>
          {isAgent && message.deliveryStatus === 'failed' && <FailedSendNotice onRetry={onRetry} />}
        </div>
      </div>
    );
  }

  // 4. Balão de Texto Padrão (Recebido / Enviado)
  return (
    <div
      className={`flex w-full mb-3 group animate-in fade-in slide-in-from-bottom-1 duration-150 ${isAgent ? 'justify-end' : 'justify-start'}`}
      data-od-id={`chat-msg-${message.id}`}
    >
      {!isEditing && (
        <HoverActionButtons
          isAgent={isAgent}
          onReply={onReply}
          onReact={onReact}
          onToggleStar={onToggleStar}
          onForward={onForward}
          onSearchForwardTargets={onSearchForwardTargets}
          starred={message.starred}
          currentReaction={message.agentReaction}
          onDelete={onDelete}
          lockedReason={message.editLockedReason}
        />
      )}
      <div
        className={`relative max-w-[85%] md:max-w-[75%] min-w-0 break-words [overflow-wrap:anywhere] rounded-2xl p-3.5 shadow-sm text-[15px] leading-relaxed transition-all ${
          isAgent
            ? 'bg-[#dff5ec] dark:bg-emerald-900/50 text-slate-900 dark:text-slate-50 rounded-br-md'
            : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 rounded-bl-md'
        }`}
      >
        {message.deleted && <DeletedBadge />}
        {message.quotedMessage && <QuotedMessagePreview quoted={message.quotedMessage} />}

        {isEditing ? (
          <div className="space-y-2">
            <textarea
              autoFocus
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setIsEditing(false);
              }}
              rows={3}
              className="w-full rounded-lg p-2 text-xs sm:text-sm leading-relaxed resize-none focus:outline-none focus:ring-2 bg-white/80 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-emerald-500/30"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isSavingEdit}
                className="px-2.5 py-1 rounded-md text-xs font-semibold transition-colors disabled:opacity-50 text-slate-500 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={isSavingEdit}
                className="px-2.5 py-1 rounded-md text-xs font-bold transition-colors disabled:opacity-60 bg-emerald-600 text-white hover:bg-emerald-700"
              >
                {isSavingEdit ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p
              className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans text-[15px] leading-relaxed select-text ${
                message.deleted ? 'italic line-through text-rose-500 dark:text-rose-400' : ''
              }`}
            >
              {message.text}
            </p>
            <div className="flex items-center justify-end gap-1.5 text-xs text-slate-400 mt-1">
              {message.canEdit && onEditMessage && (
                <button
                  type="button"
                  onClick={() => {
                    setEditText(message.text ?? '');
                    setIsEditing(true);
                  }}
                  aria-label="Editar mensagem"
                  title="Editar mensagem"
                  className="opacity-0 group-hover:opacity-100 -m-1 p-1 rounded transition-opacity hover:bg-slate-200/70 dark:hover:bg-slate-700"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
              {message.isEdited && <span className="italic opacity-80">editada</span>}
              {isAgent && message.senderName && <span className="truncate max-w-[10rem]" title="Quem enviou (só a equipe vê)">{message.senderName === "Enviada pelo celular" ? "pelo celular" : message.senderName.split(" ")[0]} ·</span>}
              <span>{message.timestamp}</span>
              {isAgent && <MessageStatusTicks status={message.deliveryStatus} />}
            </div>
            <div className="flex justify-end">
              <ReactionBadge contactReaction={message.contactReaction} agentReaction={message.agentReaction} />
            </div>
            {isAgent && message.deliveryStatus === 'failed' && <FailedSendNotice onRetry={onRetry} />}

            {/* Extração de dados de nota fiscal — sob demanda, só em mensagem do paciente
                que menciona "nota fiscal" (ver mentionsInvoiceRequest). Mesmo padrão de
                custo do "Transcrever áudio (IA)": nunca roda automático. */}
            {!isAgent && !message.deleted && mentionsInvoiceRequest(message.text ?? '') && (
              <div className="mt-2.5 pt-2.5 border-t border-black/5 dark:border-white/10">
                {invoiceData ? (
                  <div className="space-y-1">
                    {(Object.keys(INVOICE_FIELD_LABELS) as (keyof InvoiceData)[])
                      .filter((field) => invoiceData[field])
                      .map((field) => (
                        <p key={field} className="text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-bold">{INVOICE_FIELD_LABELS[field]}:</span> {invoiceData[field]}
                        </p>
                      ))}
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText(
                          (Object.keys(INVOICE_FIELD_LABELS) as (keyof InvoiceData)[])
                            .filter((field) => invoiceData[field])
                            .map((field) => `${INVOICE_FIELD_LABELS[field]}: ${invoiceData[field]}`)
                            .join('\n')
                        )
                      }
                      className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 flex items-center gap-1"
                    >
                      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copied ? 'Copiado!' : 'Copiar dados'}
                    </button>
                  </div>
                ) : (
                  onExtractInvoiceData && (
                    <button
                      type="button"
                      onClick={handleExtractInvoiceData}
                      disabled={isExtractingInvoiceData}
                      className="w-full text-left text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:opacity-60 flex items-center gap-1"
                    >
                      <FileText className="w-3 h-3" />
                      {isExtractingInvoiceData ? 'Extraindo...' : 'Extrair dados (IA)'}
                    </button>
                  )
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
