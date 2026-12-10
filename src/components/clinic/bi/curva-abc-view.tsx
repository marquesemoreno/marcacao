import { getCurvaAbc } from "@/actions/fin-dre";
import { formatCurrency } from "@/lib/format";
import type { Classe, LinhaAbc } from "@/lib/fin/curva-abc";
import { BridgeProblem, basePathOf, biCard as card, lastMonths, monthLabel, type FinScope } from "./shared";

const brl = (centavos: number) => formatCurrency(centavos / 100);
const pct = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;
const field = "mt-1 block h-9 rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950";

const COR: Record<Classe, string> = {
  A: "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300",
  B: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  C: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

function Picker({ month, periodo, basePath }: { month: string; periodo: number; basePath: string }) {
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
        <select name="abc" defaultValue={String(periodo)} className={`${field} w-32`}>
          <option value="1">1 mês</option>
          <option value="3">3 meses</option>
          <option value="12">12 meses</option>
        </select>
      </label>
      <button type="submit" className="h-9 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
        Ver
      </button>
    </form>
  );
}

function Tabela({ titulo, nota, curva }: { titulo: string; nota: string; curva: { totalCentavos: number; itens: LinhaAbc[]; classes: Record<Classe, { itens: number; centavos: number }> } }) {
  return (
    <section className={card} aria-label={titulo}>
      <h3 className="text-base font-semibold">{titulo}</h3>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{nota}</p>
      {curva.totalCentavos === 0 ? (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Sem gasto lançado no período.</p>
      ) : (
        <>
          {curva.itens.length >= 3 && (
          <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">
            <strong>{curva.classes.A.itens}</strong> de {curva.itens.length} somam {brl(curva.classes.A.centavos)} ({pct((curva.classes.A.centavos / curva.totalCentavos) * 100)} de {brl(curva.totalCentavos)}): é onde cortar faz diferença.
          </p>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="text-xs text-slate-500">
                  <th scope="col" className="pb-2 text-left font-medium">Classe</th>
                  <th scope="col" className="pb-2 text-left font-medium">Nome</th>
                  <th scope="col" className="pb-2 pl-3 text-right font-medium">Gasto</th>
                  <th scope="col" className="pb-2 pl-3 text-right font-medium">% do total</th>
                  <th scope="col" className="pb-2 pl-3 text-right font-medium">Acumulado</th>
                </tr>
              </thead>
              <tbody>
                {curva.itens.map((i) => (
                  <tr key={i.chave} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1.5">
                      <span className={`inline-block rounded px-1.5 text-xs font-semibold ${COR[i.classe]}`}>{i.classe}</span>
                    </td>
                    <th scope="row" className="py-1.5 text-left font-normal">{i.nome}</th>
                    <td className="py-1.5 pl-3 text-right tabular-nums">{brl(i.centavos)}</td>
                    <td className="py-1.5 pl-3 text-right tabular-nums">{pct(i.pct)}</td>
                    <td className="py-1.5 pl-3 text-right tabular-nums text-slate-500">{pct(i.acumulado)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Relatórios › DRE › Curva ABC (4b): onde está o grosso do gasto. A = os primeiros 80%. */
export async function CurvaAbcView({ month, periodo, modeSwitch, scope }: { month?: string; periodo?: string; modeSwitch: React.ReactNode; scope?: FinScope }) {
  const data = await getCurvaAbc(month ?? "", periodo, scope?.entidadeId);
  const head = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">
          Curva ABC dos gastos — {data.periodo === 1 ? monthLabel(data.month) : `${data.periodo} meses até ${monthLabel(data.month)}`}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">A = as contas que somam os primeiros 80% do gasto; B até 95%; C o resto.</p>
        {modeSwitch}
      </div>
      <Picker month={data.month} periodo={data.periodo} basePath={basePathOf(scope)} />
    </div>
  );
  if (!data.ok) {
    return (
      <div className="space-y-5">
        {head}
        {data.reason === "migration" ? (
          <section className={card}>
            <p className="text-sm text-slate-600 dark:text-slate-400">A Curva ABC aparece depois que a atualização do banco do módulo financeiro for aplicada.</p>
          </section>
        ) : (
          <BridgeProblem title="Curva ABC" reason={data.reason} />
        )}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {head}
      {data.contasSemClassificacao > 0 && (
        <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {data.contasSemClassificacao} conta(s) do sistema sem classificação ficaram de fora. Classifique na visão Um mês.
        </p>
      )}
      <Tabela titulo="Por conta do plano" nota="Sistema da clínica + contas lançadas no Conecta, pelo mês de emissão (as mesmas linhas da DRE)." curva={data.contas} />
      <Tabela
        titulo="Por fornecedor (só o lançado no Conecta)"
        nota="O sistema da clínica manda o total por conta, sem o fornecedor: aqui entram só as contas a pagar lançadas no Conecta."
        curva={data.fornecedores}
      />
      {data.descartadas > 0 && <p className="text-xs text-slate-400">{data.descartadas} linha(s) com dado inválido ficaram de fora.</p>}
    </div>
  );
}
