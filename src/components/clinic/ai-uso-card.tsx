import type { resumoUsoMes } from "@/lib/ai-uso";

type Resumo = ReturnType<typeof resumoUsoMes>;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const num = (n: number) => n.toLocaleString("pt-BR");
const mil = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : n >= 1_000 ? `${(n / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : num(n));
const pct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const SIT = { OK: "dentro do limite", PERTO: "perto do limite", PASSOU: "passou do limite" } as const;
const COR = { OK: "bg-emerald-500", PERTO: "bg-amber-500", PASSOU: "bg-rose-500" } as const;

/** IA › Consumo de IA da clínica no mês: total, por função, por dia e o limite (só aviso). */
export function AiUsoCard({ resumo }: { resumo: Resumo | null }) {
  if (!resumo) return null;
  const nomeMes = MESES[Number(resumo.mes.slice(5, 7)) - 1];
  const maxDia = Math.max(1, ...resumo.porDia.map((d) => d.tokens));
  const lim = resumo.limite;
  return (
    <section className="glass-surface p-5" aria-labelledby="ai-uso-titulo">
      <h2 id="ai-uso-titulo" className="text-base font-semibold text-slate-900 dark:text-slate-100">
        Consumo de IA em {nomeMes}
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Quanto a IA trabalhou para a clínica, em tokens (pedaços de texto lidos e escritos). Áudio e Jev contam só a chamada.
      </p>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p className="text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{mil(resumo.tokens)} tokens</p>
        <p className="text-sm text-slate-600 tabular-nums dark:text-slate-400">{num(resumo.chamadas)} chamadas</p>
      </div>
      {lim && (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden>
            <div className={`h-full ${COR[lim.situacao]}`} style={{ width: `${Math.min(100, lim.pctBp / 100)}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {pct(lim.pctBp)} do limite de {mil(lim.limiteTokens)} · {SIT[lim.situacao]}
            {lim.projecaoTokens != null && <> · no ritmo atual, {mil(lim.projecaoTokens)} no mês</>}
          </p>
        </div>
      )}
      {resumo.porDia.length > 0 && (
        <div className="mt-4 flex h-12 items-end gap-px" role="img" aria-label={`Tokens por dia em ${nomeMes}`}>
          {resumo.porDia.map((d) => (
            <div key={d.dia} title={`${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}: ${num(d.tokens)} tokens`} className="flex-1 rounded-t-sm bg-sky-400/80 dark:bg-sky-500/70" style={{ height: `${Math.max(d.tokens > 0 ? 4 : 1, (d.tokens / maxDia) * 100)}%` }} />
          ))}
        </div>
      )}
      {resumo.porFuncao.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nenhum uso registrado neste mês ainda.</p>
      ) : (
        <ul className="mt-4 space-y-1.5 text-sm">
          {resumo.porFuncao.map((f) => (
            <li key={f.feature} className="grid grid-cols-[1fr_auto] items-center gap-x-3">
              <span className="text-slate-700 dark:text-slate-300">{f.rotulo}</span>
              <span className="tabular-nums text-slate-600 dark:text-slate-400">
                {mil(f.tokens)} · {num(f.chamadas)} chamada(s){resumo.tokens > 0 && f.tokens > 0 ? ` · ${pct(f.pctBp)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
