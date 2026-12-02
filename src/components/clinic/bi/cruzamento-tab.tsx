import Link from "next/link";
import { getCruzamento } from "@/actions/fin-cruzamento";
import { formatBRL } from "@/lib/fin/money";
import { BridgeProblem, MonthPicker, basePathOf, biCard as card, monthLabel, type FinScope } from "./shared";

const brl = (c: number | null) => (c == null ? "—" : formatBRL(c));
const falta = (c: number | null) => (c ? "font-medium text-rose-700 dark:text-rose-400" : "text-slate-400");

/** Relatórios › Cruzamento: o que a clínica atendeu (faturou no ERP) × nota emitida × dinheiro que entrou. */
export async function CruzamentoTab({ month, scope }: { month?: string; scope?: FinScope }) {
  const basePath = basePathOf(scope);
  const data = await getCruzamento(month ?? "", scope?.entidadeId);
  const head = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Cruzamento — {monthLabel(data.mes)}</h2>
        <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">
          Faturado no sistema da clínica (guias por convênio) × notas emitidas × entradas no extrato do banco, no mesmo mês. Convênio costuma pagar no mês seguinte: &quot;não entrou&quot; ainda não é calote.
        </p>
      </div>
      <MonthPicker aba="cruzamento" month={data.mes} basePath={basePath} />
    </div>
  );
  if (!data.ok)
    return (
      <div className="space-y-5">
        {head}
        {data.reason === "migration" ? (
          <section className={card}>
            <p className="text-sm text-slate-600 dark:text-slate-400">O cruzamento aparece depois que a atualização do banco do financeiro for aplicada.</p>
          </section>
        ) : (
          <BridgeProblem title="Cruzamento" reason={data.reason} />
        )}
      </div>
    );
  const t = data.totais;
  const totais: [string, number, string][] = [
    ["Faturado (sistema da clínica)", t.faturadoCentavos, "guias do mês"],
    ["Notas emitidas", t.notasCentavos, data.temNotas ? "notas válidas emitidas no mês" : "nenhuma nota importada no mês"],
    ["Entrou no banco", t.recebidoCentavos, data.temExtrato ? "entradas do extrato, sem transferências" : "nenhum extrato importado no mês"],
  ];
  return (
    <div className="space-y-5">
      {head}
      <section className="grid gap-4 sm:grid-cols-3" aria-label="Totais do mês">
        {totais.map(([titulo, valor, detalhe]) => (
          <div key={titulo} className={card}>
            <p className="text-xs text-slate-500 dark:text-slate-400">{titulo}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{formatBRL(valor)}</p>
            <p className="text-xs text-slate-500">{detalhe}</p>
          </div>
        ))}
      </section>

      {data.achados.length > 0 && (
        <section className={card} aria-labelledby="cruz-achados">
          <h3 id="cruz-achados" className="font-semibold">
            O que conferir
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300" data-valor>
            {data.achados.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">
            Nota faltando: emita ou importe o XML em{" "}
            <Link href={`${basePath}?aba=notas`} className="underline">
              Notas fiscais
            </Link>
            . Entrada faltando: importe o extrato na{" "}
            <Link href={`${basePath}?aba=conciliacao`} className="underline">
              Conciliação
            </Link>
            .
          </p>
        </section>
      )}

      <section className={card} aria-label="Por convênio">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                <th className="py-2 pr-3 font-medium">Convênio</th>
                <th className="py-2 pr-3 text-right font-medium">Faturado</th>
                <th className="py-2 pr-3 text-right font-medium">Nota emitida</th>
                <th className="py-2 pr-3 text-right font-medium">Sem nota</th>
                <th className="py-2 pr-3 text-right font-medium">Entrou no banco</th>
                <th className="py-2 text-right font-medium">Não entrou</th>
              </tr>
            </thead>
            <tbody>
              {data.porConvenio.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-3 text-slate-500">
                    Nada faturado no mês.
                  </td>
                </tr>
              )}
              {data.porConvenio.map((c) => (
                <tr key={c.nome} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3">{c.nome}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{brl(c.faturadoCentavos)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{brl(c.notaCentavos)}</td>
                  <td className={`py-2 pr-3 text-right tabular-nums ${falta(c.semNotaCentavos)}`}>{brl(c.semNotaCentavos)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{c.recebidoCentavos == null ? <span title="O banco não diz de qual paciente veio">—</span> : brl(c.recebidoCentavos)}</td>
                  <td className={`py-2 text-right tabular-nums ${falta(c.naoRecebidoCentavos)}`}>{brl(c.naoRecebidoCentavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          A nota de convênio é ligada pelo nome do tomador; a entrada no banco, pelo nome do convênio na descrição do extrato. No particular, a nota de pessoa física não guarda o paciente, então só o total fecha.
          {data.notasOutrosCentavos > 0 && ` Notas para outros tomadores: ${formatBRL(data.notasOutrosCentavos)}.`}
        </p>
      </section>
    </div>
  );
}
