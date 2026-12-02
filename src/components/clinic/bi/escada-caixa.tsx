import Link from "next/link";
import { getEscadaCaixa } from "@/actions/fin-fluxo";
import { formatBRL } from "@/lib/fin/money";
import { biCard as card, brDate, monthLabel } from "./shared";

const tom = (c: number) => (c < 0 ? "text-rose-700 dark:text-rose-400" : "");

/** Fluxo de caixa › escada da margem de contribuição: o caixa realizado do mês, degrau a degrau.
 * Cada degrau abre os lançamentos que o compõem. */
export async function EscadaCaixa({ month, entidadeId, recebidoExternoCentavos, basePath }: { month: string; entidadeId?: string; recebidoExternoCentavos?: number | null; basePath: string }) {
  const data = await getEscadaCaixa(month, entidadeId, recebidoExternoCentavos ?? null);
  if (!data.ok) return null;
  return (
    <section className={card} aria-labelledby="escada-titulo">
      <h3 id="escada-titulo" className="font-semibold">
        Caixa do mês em margem de contribuição — {monthLabel(data.mes)}
      </h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        O dinheiro que de fato entrou e saiu (pagamentos, tarifas e ajustes lançados no Conecta), pela conta do plano. Transferência entre contas não entra. Clique num degrau para ver os lançamentos.
      </p>
      {data.movimentos === 0 && !data.degraus[0].externo ? (
        <p className="mt-3 text-sm text-slate-500">
          Nenhum pagamento ou recebimento lançado neste mês. Pague contas em{" "}
          <Link href={`${basePath}?aba=pagar`} className="underline">
            Contas a pagar
          </Link>{" "}
          ou concilie o extrato.
        </p>
      ) : (
        <div className="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {data.degraus.map((d) =>
            d.subtotal ? (
              <div key={d.chave} className="flex justify-between gap-3 py-2 font-semibold">
                <span>{d.rotulo}</span>
                <span className={`tabular-nums ${tom(d.centavos)}`}>{formatBRL(d.centavos)}</span>
              </div>
            ) : d.itens.length === 0 ? (
              <div key={d.chave} className="flex justify-between gap-3 py-2 text-slate-600 dark:text-slate-400">
                <span>
                  {d.rotulo}
                  {d.externo && <span className="ml-1 text-xs">(recebido no sistema da clínica)</span>}
                </span>
                <span className={`tabular-nums ${tom(d.centavos)}`}>{formatBRL(d.centavos)}</span>
              </div>
            ) : (
              <details key={d.chave} className="group py-2">
                <summary className="flex cursor-pointer list-none justify-between gap-3 text-slate-700 dark:text-slate-300">
                  <span>
                    <span className="mr-1 inline-block text-slate-400 transition group-open:rotate-90" aria-hidden>
                      ›
                    </span>
                    {d.rotulo} <span className="text-xs text-slate-500">({d.itens.length})</span>
                  </span>
                  <span className={`tabular-nums ${tom(d.centavos)}`}>{formatBRL(d.centavos)}</span>
                </summary>
                <ul className="mt-2 space-y-1 pl-5 text-xs text-slate-600 dark:text-slate-400">
                  {d.itens.map((i, k) => (
                    <li key={`${i.movimentoId}-${k}`} className="flex justify-between gap-3">
                      <span>
                        {brDate(i.data)} · {i.descricao ?? "—"} · <span className="text-slate-500">{i.conta}</span>
                      </span>
                      <span className={`tabular-nums ${tom(i.valorCentavos)}`}>{formatBRL(i.valorCentavos)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ),
          )}
        </div>
      )}
    </section>
  );
}
