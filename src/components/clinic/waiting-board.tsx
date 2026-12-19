"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Inbox, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/clinic/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getWaitingBoard, setUnansweredReturnMinutes, type WaitingRow } from "@/actions/waiting-board";
import { RETURN_MINUTE_OPTIONS } from "@/lib/queue-return";
import { errorMessage } from "@/lib/error-message";

type Board = Awaited<ReturnType<typeof getWaitingBoard>>;

const REFRESH_MS = 60_000;

/** "há 5 min", "há 2 h 10 min", "há 3 dias" — tempo de relógio, não só horário comercial. */
function sinceLabel(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `há ${h} h ${min % 60} min` : `há ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "há 1 dia" : `há ${d} dias`;
}

export function WaitingBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setBoard(await getWaitingBoard());
      setNow(Date.now());
      setError(null);
    } catch (e) {
      setError(errorMessage(e, "Não foi possível carregar."));
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  async function changeMinutes(value: string) {
    setSaving(true);
    try {
      const minutes = value ? Number(value) : null;
      await setUnansweredReturnMinutes(minutes);
      toast.success(minutes ? `Sem resposta em ${minutes} min úteis, a conversa volta para Não Atribuídas.` : "Volta à fila desligada.");
      await load();
    } catch (e) {
      toast.error(errorMessage(e, "Não foi possível salvar."));
    } finally {
      setSaving(false);
    }
  }

  const subtitle = board
    ? `${board.waiting.length} esperando · ${board.inService.length} em atendimento · ${board.resolvedToday} finalizadas hoje`
    : undefined;

  return (
    <div className="soft-canvas h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6 md:p-8">
        <PageHeader title="Esperando" subtitle={subtitle} />

        {board?.canConfigure && (
          <section className="glass-surface flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="min-w-[16rem] flex-1">
              <h2 className="text-sm font-semibold">Volta à fila</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Conversa com dono e paciente sem resposta volta para Não Atribuídas, com uma nota dizendo quem não respondeu. Conta só o horário
                comercial, no máximo 2 vezes seguidas.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <span className="sr-only">Prazo da volta à fila</span>
              {saving && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden />}
              <select
                value={board.returnMinutes ?? ""}
                disabled={saving}
                onChange={(e) => changeMinutes(e.target.value)}
                className="h-9 rounded-full border border-slate-200 bg-white px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:border-white/10 dark:bg-slate-900"
              >
                <option value="">Desligado</option>
                {RETURN_MINUTE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    Depois de {m} min
                  </option>
                ))}
              </select>
            </label>
          </section>
        )}

        {error && (
          <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
            {error}
          </p>
        )}
        {!board && !error && (
          <div role="status" className="grid gap-4 md:grid-cols-2">
            <span className="sr-only">Carregando</span>
            <Skeleton className="h-64 rounded-[1.25rem]" />
            <Skeleton className="h-64 rounded-[1.25rem]" />
          </div>
        )}

        {board && (
          <div className="grid gap-4 md:grid-cols-2">
            <Column title="Aguardando resposta" empty="Ninguém esperando agora." rows={board.waiting} now={now} showSince />
            <Column title="Em atendimento" empty="Nenhuma conversa em atendimento." rows={board.inService} now={now} />
          </div>
        )}
      </div>
    </div>
  );
}

function Column({ title, empty, rows, now, showSince }: { title: string; empty: string; rows: WaitingRow[]; now: number; showSince?: boolean }) {
  return (
    <section className="glass-surface p-5">
      <h2 className="text-sm font-semibold">
        {title} <span className="text-sm font-normal text-slate-500 tabular-nums">({rows.length})</span>
      </h2>
      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <Inbox className="size-8 text-slate-400" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-slate-600 dark:text-slate-400">{empty}</p>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/clinic/inbox?c=${r.id}`}
                prefetch={false}
                className="flex items-center justify-between -mx-2 gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.04] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="block truncate text-xs text-slate-500">{r.assigneeName ?? "Sem dono"}</span>
                </span>
                {showSince && r.since && (
                  <span className="shrink-0 text-sm tabular-nums text-amber-800 dark:text-amber-300">{sinceLabel(r.since, now)}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
