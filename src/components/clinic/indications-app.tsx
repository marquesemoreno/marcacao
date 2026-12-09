"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2, MessageCircle, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/clinic/page-header";
import {
  deleteClinicalIndication,
  listOpenIndications,
  resolveClinicalIndication,
  type OpenIndicationItem,
} from "@/actions/clinical-indication";
import { INDICATION_LABELS } from "@/lib/clinical-indication";
import { formatBRL } from "@/lib/fin/money";

const ghostBtn =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50";
const select =
  "h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50";

type Data = Awaited<ReturnType<typeof listOpenIndications>>;

/** Funil clínico, fatia 3 (09/12/2026): o que o médico indicou e o paciente ainda não fez.
 * Exame e procedimento fecham sozinhos quando o paciente volta na agenda; o resto, à mão.
 * Nada sai sozinho pelo WhatsApp: a recepção copia a mensagem e cola na conversa. */
export function IndicationsApp() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [talking, setTalking] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    listOpenIndications()
      .then((d) => {
        setData(d);
        if (d.autoClosed) toast.success(`${d.autoClosed} ${d.autoClosed === 1 ? "indicação realizada" : "indicações realizadas"}, vistas na agenda.`);
      })
      .catch(() => toast.error("Não foi possível carregar as indicações."));
  }, []);
  useEffect(load, [load]);

  const remove = (id: string) => setData((d) => (d ? { ...d, items: d.items.filter((i) => i.id !== id) } : d));

  async function run(id: string, action: () => Promise<{ error?: string }>, ok: string) {
    setBusy(id);
    const r = await action().catch(() => ({ error: "Não foi possível salvar. Tente de novo." }));
    setBusy(null);
    if (r.error) return void toast.error(r.error);
    toast.success(ok);
    setGiving(null);
    remove(id);
  }

  async function copyAndOpen(item: OpenIndicationItem) {
    await navigator.clipboard.writeText(drafts[item.id] ?? item.message).catch(() => {});
    if (!item.conversationId) return void toast.success("Mensagem copiada. O paciente ainda não tem conversa no Chat.");
    toast.success("Mensagem copiada. Cole na conversa e revise antes de enviar.");
    router.push(`/clinic/inbox?c=${item.conversationId}`);
  }

  const items = data?.items ?? [];
  const total = items.reduce((s, i) => s + (i.valueCentavos ?? 0), 0);
  const subtitle = !data
    ? "O que o médico indicou e o paciente ainda não fez."
    : items.length === 0
      ? "Nenhuma indicação em aberto."
      : `${items.length} em aberto${total ? ` · ${formatBRL(total)} estimados` : ""}`;

  return (
    <div className="h-full overflow-y-auto soft-canvas">
      <div className="space-y-5 p-4 sm:p-6 max-w-3xl">
        <PageHeader title="Indicações em aberto" subtitle={subtitle} />

        {!data && (
          <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando e conferindo a agenda…
          </p>
        )}

        {data && items.length === 0 && (
          <p className="glass-surface p-5 text-sm text-slate-600 dark:text-slate-400">
            Quando a recepção marcar um paciente como Atendido na Agenda e anotar o que o médico indicou, a indicação aparece aqui até o
            paciente fazer. Exame e procedimento saem sozinhos quando ele volta na agenda.
          </p>
        )}

        {items.length > 0 && (
          <ul className="glass-surface divide-y divide-slate-200/70 dark:divide-slate-800 px-4 sm:px-5">
            {items.map((item) => {
              const disabled = busy === item.id;
              return (
                <li key={item.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold">{item.patientName}</span>
                    <span className="text-sm text-slate-700 dark:text-slate-300">
                      {INDICATION_LABELS[item.kind]}
                      {item.description ? `: ${item.description}` : ""}
                    </span>
                    {item.valueCentavos != null && <span className="text-sm tabular-nums text-slate-700 dark:text-slate-300">{formatBRL(item.valueCentavos)}</span>}
                    <span className={`text-xs ${item.daysOpen >= 30 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}`}>
                      {item.daysOpen === 0 ? "hoje" : `há ${item.daysOpen} dia${item.daysOpen === 1 ? "" : "s"}`}
                      {item.doctorName ? ` · ${item.doctorName}` : ""}
                    </span>
                  </div>

                  {giving === item.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select aria-label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} className={select}>
                        <option value="">Por que não vai fazer?</option>
                        {data!.lossReasons.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={disabled || !reason}
                        onClick={() => run(item.id, () => resolveClinicalIndication(item.id, "DESISTIU", reason), "Marcado: não vai fazer.")}
                        className={ghostBtn}
                      >
                        Confirmar
                      </button>
                      <button type="button" onClick={() => setGiving(null)} className={ghostBtn}>
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => run(item.id, () => resolveClinicalIndication(item.id, "REALIZADA"), "Marcado: realizou.")}
                        className={ghostBtn}
                      >
                        <Check className="h-4 w-4 text-emerald-600" aria-hidden /> Realizou
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setGiving(item.id);
                          setReason("");
                        }}
                        className={ghostBtn}
                      >
                        <X className="h-4 w-4 text-rose-600" aria-hidden /> Não vai fazer
                      </button>
                      <button type="button" onClick={() => setTalking(talking === item.id ? null : item.id)} className={ghostBtn} aria-expanded={talking === item.id}>
                        <MessageCircle className="h-4 w-4" aria-hidden /> Chamar no WhatsApp
                      </button>
                      {item.canDelete && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => run(item.id, () => deleteClinicalIndication(item.id), "Anotação apagada.")}
                          title="Anotou errado? Dá para apagar só hoje."
                          className={`${ghostBtn} ml-auto text-slate-500`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden /> Apagar
                        </button>
                      )}
                    </div>
                  )}

                  {talking === item.id && (
                    <div className="space-y-2">
                      <textarea
                        aria-label={`Mensagem para ${item.patientName}`}
                        rows={3}
                        value={drafts[item.id] ?? item.message}
                        onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                        className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                      />
                      <button
                        type="button"
                        onClick={() => copyAndOpen(item)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700"
                      >
                        {item.conversationId ? "Copiar e abrir conversa" : "Copiar mensagem"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
