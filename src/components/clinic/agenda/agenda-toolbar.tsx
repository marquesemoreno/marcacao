"use client";

import { ChevronLeft, ChevronRight, ListChecks, Loader2, RefreshCw, Ticket } from "lucide-react";

export type AgendaView = "dia" | "semana" | "mes" | "medico";

export const AGENDA_VIEWS: { id: AgendaView; label: string; key: string }[] = [
  { id: "dia", label: "Dia", key: "D" },
  { id: "semana", label: "Semana", key: "S" },
  { id: "mes", label: "Mês", key: "M" },
  { id: "medico", label: "Por médico", key: "P" },
];

const focusRing = "focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50";

/** Barra de cima da Agenda: navegação de data e seletor de visão. Atalhos (ver
 * AgendaApp): ← → muda o período, H volta pra hoje, D/S/M/P troca a visão. */
export function AgendaToolbar({
  label,
  shortLabel,
  view,
  loading,
  onPrev,
  onToday,
  onNext,
  onView,
  onRefresh,
  onWaitlist,
  onSenhas,
  waitlistCount,
  live = false,
}: {
  label: string;
  /** Versão curta da data pro celular ("Ter, 03/11"). */
  shortLabel?: string;
  view: AgendaView;
  loading: boolean;
  onPrev: () => void;
  onToday: () => void;
  onNext: () => void;
  onView: (v: AgendaView) => void;
  onRefresh: () => void;
  onWaitlist: () => void;
  /** Abre a fila de senhas do totem (sem sair da Agenda). */
  onSenhas?: () => void;
  /** Pacientes aguardando vaga; null enquanto não carregou. */
  waitlistCount: number | null;
  /** Recebendo avisos em tempo real (Realtime conectado). */
  live?: boolean;
}) {
  const navBtn = `inline-flex items-center justify-center h-10 rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs hover:bg-white dark:bg-white/[0.08] dark:ring-white/10 dark:hover:bg-white/[0.14] text-slate-700 dark:text-slate-200 ${focusRing}`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <button type="button" onClick={onPrev} className={`${navBtn} w-9 shrink-0`} aria-label="Período anterior" title="Anterior (←)">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button type="button" onClick={onToday} className={`${navBtn} px-3 text-sm font-medium`} title="Hoje (H)">
          Hoje
        </button>
        <button type="button" onClick={onNext} className={`${navBtn} w-9 shrink-0`} aria-label="Próximo período" title="Próximo (→)">
          <ChevronRight className="w-4 h-4" />
        </button>
        <h1 className="ml-1 truncate text-lg md:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 first-letter:uppercase" aria-live="polite">
          {shortLabel ? (
            <>
              <span className="sm:hidden">{shortLabel}</span>
              <span className="hidden sm:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </h1>
        <button
          type="button"
          onClick={onRefresh}
          className={`ml-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-600 dark:text-slate-400 hover:text-slate-800 hover:bg-white/70 dark:hover:bg-white/10 dark:hover:text-slate-200 ${focusRing}`}
          aria-label={loading ? "Carregando agenda" : "Atualizar agenda"}
          title="Atualizar"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        </button>
        {live && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400" title="Mudanças de outras telas e o “Cheguei” do paciente aparecem na hora">
            <span className="size-2 rounded-full bg-emerald-500" aria-hidden /> Ao vivo
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={onWaitlist}
        className={`${navBtn} gap-1.5 px-2.5 text-sm font-medium xl:px-3`}
        title="Lista de espera — pacientes esperando uma vaga abrir"
        aria-label={`Lista de espera${waitlistCount ? `, ${waitlistCount}` : ""}`}
      >
        <ListChecks className="w-4 h-4" aria-hidden />
        <span className="hidden xl:inline">Lista de espera</span>{waitlistCount ? <span className="tabular-nums rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">{waitlistCount}</span> : null}
      </button>
      {onSenhas && (
        <button type="button" onClick={onSenhas} className={`${navBtn} gap-1.5 px-2.5 text-sm font-medium xl:px-3`} title="Senhas do totem — chamar a próxima na TV" aria-label="Senhas">
          <Ticket className="w-4 h-4" aria-hidden />
          <span className="hidden xl:inline">Senhas</span>
        </button>
      )}
      <div role="group" aria-label="Visão da agenda" className="inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden glass-surface !rounded-full p-1">
        {AGENDA_VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={view === v.id}
            onClick={() => onView(v.id)}
            title={`${v.label} (${v.key})`}
            className={`shrink-0 px-2.5 sm:px-3 h-8 text-sm font-medium rounded-full ${focusRing} ${
              view === v.id
                ? "bg-forest text-white dark:bg-emerald-500 dark:text-forest-900"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>
    </div>
  );
}
