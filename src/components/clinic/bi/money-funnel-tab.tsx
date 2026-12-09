import Link from "next/link";
import { AlertTriangle, ArrowRight, Droplet } from "lucide-react";
import { getMoneyFunnel } from "@/actions/money-funnel";
import { formatBRL } from "@/lib/fin/money";
import type { Etapa, FunnelPeriod, Goteira, Passo } from "@/lib/money-funnel";
import { biCard as card, brDate } from "./shared";

const PERIODS: { key: FunnelPeriod; label: string }[] = [
  { key: "mes", label: "Este mês" },
  { key: "mes-anterior", label: "Mês passado" },
];

export function parseFunnelPeriod(raw?: string): FunnelPeriod {
  return raw === "mes-anterior" ? raw : "mes";
}

const pctBR = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const fmtPasso = (p: Passo) => (p.dinheiro ? formatBRL(p.valor) : p.valor.toLocaleString("pt-BR"));

function GoteiraLinha({ g, destaque }: { g: Goteira; destaque?: boolean }) {
  return (
    <div className={`space-y-1 rounded-xl p-3 ${destaque ? "bg-rose-50 dark:bg-rose-950/40" : "bg-rose-50/60 dark:bg-rose-950/20"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-medium text-rose-900 dark:text-rose-200">
          <Droplet className="size-3.5 shrink-0" aria-hidden />
          {g.label}
        </span>
        <span className="text-sm font-semibold tabular-nums text-rose-800 dark:text-rose-300">
          {g.valorCentavos !== null ? formatBRL(g.valorCentavos) : `${g.quantidade}`}
        </span>
      </div>
      {(g.conta || g.estimativa) && (
        <p className="text-xs text-rose-900/70 dark:text-rose-200/70">
          {g.conta}
          {g.estimativa && g.valorCentavos !== null && " · estimativa com o ticket médio"}
        </p>
      )}
      <Link href={g.acaoHref} className="inline-flex items-center gap-1 text-xs font-semibold text-rose-900 underline-offset-2 hover:underline dark:text-rose-200">
        {g.acaoLabel}
        <ArrowRight className="size-3" aria-hidden />
      </Link>
    </div>
  );
}

function EtapaCard({ e, n }: { e: Etapa; n: number }) {
  return (
    <section aria-labelledby={`etapa-${e.key}`} className={`${card} flex flex-col gap-3`}>
      <h3 id={`etapa-${e.key}`} className="flex items-center gap-2 text-base font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-slate-900 text-xs text-white dark:bg-white dark:text-slate-900">{n}</span>
        {e.titulo}
      </h3>

      {e.estado === "sem_dado" ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Sem dado neste período.</p>
      ) : (
        <>
          {e.passos.length > 0 && (
            <ol className="space-y-1.5">
              {e.passos.map((p) => (
                <li key={p.label} className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-slate-700 dark:text-slate-300">{p.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{fmtPasso(p)}</span>
                    {p.taxa !== null && <span className="text-xs text-slate-500 dark:text-slate-400"> ({pctBR(p.taxa)} da linha de cima)</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {e.indicadores.length > 0 && (
            <dl className="space-y-1.5">
              {e.indicadores.map((i) => (
                <div key={i.label} className="flex items-baseline justify-between gap-2 text-sm">
                  <dt className="text-slate-700 dark:text-slate-300">{i.label}</dt>
                  <dd className="font-semibold tabular-nums">{i.valorCentavos !== null ? formatBRL(i.valorCentavos) : "—"}</dd>
                </div>
              ))}
            </dl>
          )}
          {e.goteiras.map((g) => (
            <GoteiraLinha key={g.key} g={g} />
          ))}
        </>
      )}

      {e.naoMedido.length > 0 && (
        <div className="mt-auto space-y-1 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Ainda não medido</p>
          <ul className="space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            {e.naoMedido.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Relatórios › Caminho do dinheiro: o mês da campanha ao resultado, com as perdas em R$. */
export async function MoneyFunnelTab({ period }: { period: FunnelPeriod }) {
  const d = await getMoneyFunnel(period);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Caminho do dinheiro</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {brDate(d.range.from)} a {brDate(d.range.to)} · fotografia do mês: as conversas do mês não são, necessariamente, os mesmos pacientes das consultas do mês
          </p>
        </div>
        <nav aria-label="Período" className="glass-surface !rounded-full flex gap-1 p-1">
          {PERIODS.map((p) => (
            <Link
              key={p.key}
              href={`/clinic/relatorio?aba=dinheiro&periodo=${p.key}`}
              aria-current={p.key === period ? "page" : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                p.key === period ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-white/10"
              }`}
            >
              {p.label}
            </Link>
          ))}
        </nav>
      </div>

      <section aria-labelledby="onde-agir" className={`${card} space-y-3`}>
        <h3 id="onde-agir" className="text-base font-semibold">Onde agir primeiro</h3>
        {d.ondeAgir.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {d.semTicket ? "Cadastre o ticket médio de consulta em Configurações para ver as perdas em R$." : "Nenhuma perda em R$ encontrada neste período."}
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {d.ondeAgir.map((g) => (
              <GoteiraLinha key={g.key} g={g} destaque />
            ))}
          </div>
        )}
        {d.semTicket && d.ondeAgir.length > 0 && (
          <p className="text-xs text-slate-600 dark:text-slate-400">Sem ticket médio cadastrado: faltas e conversas perdidas aparecem só em quantidade.</p>
        )}
      </section>

      {d.agendaDiasSemPonte.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="size-3.5" aria-hidden />
          Agenda incompleta: o sistema da clínica não respondeu em {d.agendaDiasSemPonte.length} dia(s).
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {d.etapas.map((e, i) => (
          <EtapaCard key={e.key} e={e} n={i + 1} />
        ))}
      </div>
    </div>
  );
}
