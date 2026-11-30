import type { AiQuality, RateBlock } from "@/lib/ai-quality";

function pct(rate: number | null) {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

function weekLabel(iso: string) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

function Kpi({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="rounded-2xl bg-white/60 p-4 ring-1 ring-slate-900/5 dark:bg-white/[0.04] dark:ring-white/10">
      <p className="text-sm text-slate-600 dark:text-slate-300">{title}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{note}</p>
    </div>
  );
}

function judgedNote(block: RateBlock, noun: string) {
  if (!block.total) return `Nenhuma ${noun} no período`;
  const pending = block.total - block.judged;
  return `${block.withoutTeam} de ${block.judged} ${noun}${block.judged === 1 ? "" : "s"}${pending ? ` · ${pending} ainda nas primeiras 24 h` : ""}`;
}

/** Qualidade da IA para a gestão (tela /clinic/ia). Conta é feita em src/lib/ai-quality.ts. */
export function AiQualityCard({ data }: { data: AiQuality & { days: number } }) {
  const totalActions = data.replies.total + data.confirmations.total + data.reschedules + data.cancellations + data.escalations.total;
  if (!totalActions) return null;
  const extras = [
    data.replies.rewritten && `${data.replies.rewritten} resposta${data.replies.rewritten === 1 ? "" : "s"} reescrita${data.replies.rewritten === 1 ? "" : "s"} pela trava clínica`,
    data.reschedules && `${data.reschedules} pedido${data.reschedules === 1 ? "" : "s"} de remarcação registrado${data.reschedules === 1 ? "" : "s"}`,
    data.cancellations && `${data.cancellations} cancelamento${data.cancellations === 1 ? "" : "s"} feito${data.cancellations === 1 ? "" : "s"} pela IA`,
  ].filter(Boolean);

  return (
    <section aria-labelledby="qualidade-ia-titulo" className="glass-surface space-y-4 p-5">
      <div>
        <h2 id="qualidade-ia-titulo" className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Qualidade da IA · últimos {data.days} dias
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Quanto a IA resolveu sem ninguém da equipe precisar escrever ao paciente nas 24 horas seguintes.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi title="Respostas resolvidas sozinha" value={pct(data.replies.rate)} note={judgedNote(data.replies, "resposta")} />
        <Kpi title="Confirmações sem a equipe" value={pct(data.confirmations.rate)} note={judgedNote(data.confirmations, "confirmação")} />
        <Kpi
          title="Passou para a equipe"
          value={pct(data.escalations.rate)}
          note={`${data.escalations.total} passage${data.escalations.total === 1 ? "m" : "ns"} no período`}
        />
      </div>

      {extras.length > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{extras.join(" · ")}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        {data.escalations.reasons.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">Por que passou para a equipe</h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {data.escalations.reasons.map((r) => (
                <li key={r.label} className="flex justify-between gap-3">
                  <span className="text-slate-700 dark:text-slate-300">{r.label}</span>
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">{r.count}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {data.weekly.length > 1 && (
          <div>
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">Semana a semana</h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {data.weekly.map((w) => (
                <li key={w.weekStart} className="flex justify-between gap-3">
                  <span className="text-slate-700 dark:text-slate-300">Semana de {weekLabel(w.weekStart)}</span>
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">
                    {w.actions} {w.actions === 1 ? "ação" : "ações"} · {pct(w.rate)} sem a equipe
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Medida indireta: a equipe entrar na conversa não quer dizer que a IA errou (às vezes é só um complemento), mas
        uma taxa caindo é sinal para revisar as instruções da IA.
      </p>
    </section>
  );
}
