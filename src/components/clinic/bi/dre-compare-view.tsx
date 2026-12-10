import { getOwnerDreComparison } from "@/actions/fin-dre";
import { formatCurrency } from "@/lib/format";
import type { CompareRow } from "@/lib/fin/dre-compare";
import { BridgeProblem, basePathOf, biCard as card, lastMonths, monthLabel, type FinScope } from "./shared";

const brl = (centavos: number) => formatCurrency(centavos / 100);
const pctText = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")}%`;
const tone = (centavos: number) => (centavos < 0 ? "text-rose-700 dark:text-rose-400" : "");

/** Variação do último mês: verde quando melhora o resultado, vermelho quando piora. */
function Variacao({ v }: { v: number | null }) {
  if (v === null) return <span className="text-slate-400">—</span>;
  if (Math.abs(v) < 0.0005) return <span className="text-slate-500">0,0%</span>;
  const melhora = v > 0;
  return (
    <span className={melhora ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}>
      {melhora ? "▲" : "▼"} {pctText(Math.abs(v))}
    </span>
  );
}

const field = "mt-1 block h-9 rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950";

function ComparePicker({ month, meses, basePath }: { month: string; meses: number | "ano"; basePath: string }) {
  return (
    <form action={basePath} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="aba" value="dre" />
      <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
        Até
        <select name="mes" defaultValue={month} className={`${field} w-32`}>
          {lastMonths(13).map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
        Período
        <select name="meses" defaultValue={String(meses)} className={`${field} w-56`}>
          <option value="3">3 meses</option>
          <option value="6">6 meses</option>
          <option value="12">12 meses</option>
          <option value="ano">Mesmo mês do ano anterior</option>
        </select>
      </label>
      <button type="submit" className="h-9 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
        Ver
      </button>
    </form>
  );
}

/** Relatórios › DRE › Comparar meses: análise horizontal (mês a mês, variação do último) e
 * vertical (% da receita bruta de cada mês, ao passar o mouse e no total). */
export async function DreCompareView({ month, meses, modeSwitch, scope }: { month?: string; meses?: string; modeSwitch: React.ReactNode; scope?: FinScope }) {
  const data = await getOwnerDreComparison(month ?? "", meses, scope?.entidadeId);
  const ano = data.meses === "ano";
  const head = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{ano ? `DRE — ${monthLabel(data.month)} contra o ano anterior` : `DRE — ${data.meses} meses até ${monthLabel(data.month)}`}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {ano ? "O mês ao lado do mesmo mês do ano passado. A última coluna é a variação contra o ano passado." : "Cada mês lado a lado. A última coluna compara o último mês com o anterior."}
        </p>
        {modeSwitch}
      </div>
      <ComparePicker month={data.month} meses={data.meses} basePath={basePathOf(scope)} />
    </div>
  );

  if (!data.ok) {
    return (
      <div className="space-y-5">
        {head}
        {data.reason === "migration" ? (
          <section className={card}>
            <p className="text-sm text-slate-600 dark:text-slate-400">A DRE aparece depois que a atualização do banco do módulo financeiro for aplicada.</p>
          </section>
        ) : (
          <BridgeProblem title="DRE" reason={data.reason} />
        )}
      </div>
    );
  }

  const { comparacao, contasSemClassificacao, descartadas } = data;
  const receita = comparacao.linhas.find((l) => l.key === "s:1");
  const semMovimento = comparacao.linhas.every((l) => l.valores.every((v) => v === 0));
  // Ano anterior vazio = sem dado (a clínica não usava, ou o sistema não tem), não queda de 100%.
  const anoVazio = ano && comparacao.linhas.every((l) => l.valores[0] === 0);
  return (
    <div className="space-y-5">
      {head}
      {contasSemClassificacao > 0 && (
        <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {contasSemClassificacao} conta(s) do sistema sem classificação em algum destes meses ficaram de fora. Classifique na visão por mês.
        </p>
      )}
      {anoVazio && !semMovimento && (
        <p role="status" className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Sem dado em {monthLabel(comparacao.meses[0])}: não há lançamento classificado no ano anterior para comparar.
        </p>
      )}
      <section className={card} aria-label="DRE comparativa">
        {semMovimento ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">Nenhum lançamento classificado no período.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: `${280 + comparacao.meses.length * 110 + 300}px` }}>
              <thead>
                <tr className="text-xs text-slate-500">
                  <th scope="col" className="pb-2 text-left font-medium">
                    Conta
                  </th>
                  {comparacao.meses.map((m) => (
                    <th key={m} scope="col" className="whitespace-nowrap pb-2 pl-4 text-right font-medium">
                      {monthLabel(m)}
                    </th>
                  ))}
                  {!ano && (
                    <>
                      <th scope="col" className="pb-2 pl-3 text-right font-medium">
                        Total
                      </th>
                      <th scope="col" className="pb-2 pl-3 text-right font-medium">
                        % da receita
                      </th>
                    </>
                  )}
                  <th scope="col" className="pb-2 pl-3 text-right font-medium">
                    Variação
                  </th>
                </tr>
              </thead>
              <tbody>
                {comparacao.linhas.map((l) => (
                  <Row key={l.key} l={l} receitaTotal={receita?.total ?? 0} semTotal={ano} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-400">
          Passe o mouse num valor para ver quanto ele pesa na receita do mês.{!ano && " A coluna % da receita é o peso no período todo."} O mês vem da emissão do título.
          {descartadas > 0 && ` ${descartadas} linha(s) com dado inválido ficaram de fora.`}
        </p>
      </section>
    </div>
  );
}

function Row({ l, receitaTotal, semTotal }: { l: CompareRow; receitaTotal: number; semTotal: boolean }) {
  const cls =
    l.nivel === "subtotal"
      ? "border-t-2 border-slate-200 font-semibold dark:border-slate-700"
      : l.nivel === "secao"
        ? "font-medium"
        : "text-slate-600 dark:text-slate-400";
  const pad = l.nivel === "secao" ? "pt-3 pb-1" : l.nivel === "subtotal" ? "py-2" : "py-0.5";
  return (
    <tr className={cls}>
      <th scope="row" className={`${pad} min-w-[12rem] max-w-[18rem] text-left ${l.nivel === "linha" ? "pl-4 font-normal" : ""} ${l.nivel === "secao" ? "font-medium" : ""}`}>
        {l.nivel === "subtotal" ? `= ${l.label}` : l.label}
      </th>
      {l.valores.map((v, i) => (
        <td key={i} className={`${pad} whitespace-nowrap pl-4 text-right tabular-nums ${tone(v)}`} title={l.pesos[i] === null ? undefined : `${pctText(l.pesos[i]!)} da receita do mês`}>
          {brl(v)}
        </td>
      ))}
      {!semTotal && (
        <>
          <td className={`${pad} whitespace-nowrap pl-4 text-right tabular-nums ${tone(l.total)}`}>
            {brl(l.total)}
          </td>
          <td className={`${pad} pl-3 text-right tabular-nums text-slate-500`}>{receitaTotal > 0 ? pctText(l.total / receitaTotal) : "—"}</td>
        </>
      )}
      <td className={`${pad} pl-3 text-right tabular-nums text-xs`}>
        <Variacao v={l.variacao} />
      </td>
    </tr>
  );
}
