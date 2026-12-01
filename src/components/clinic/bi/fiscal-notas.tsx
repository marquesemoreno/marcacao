import { getNotasFiscais } from "@/actions/fin-fiscal";
import { formatCurrency } from "@/lib/format";
import { FiscalNotasUpload } from "./fiscal-notas-upload";
import { biCard as card, brDate } from "./shared";

const NIVEL: Record<string, string> = {
  ERRO: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  RISCO: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  ALERTA: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
};
const brl = (c: number) => formatCurrency(c / 100);

/** Fiscal › Notas emitidas (F3): cada NFS-e lida do XML, conferida na regra da data dela. */
export async function FiscalNotas({ entidadeId }: { entidadeId?: string }) {
  const data = await getNotasFiscais(entidadeId);
  const tile = (rotulo: string, valor: string | number, tom = "") => (
    <div className="rounded-xl bg-white/60 px-4 py-3 dark:bg-white/5">
      <div className={`text-2xl font-semibold tabular-nums ${tom}`}>{valor}</div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{rotulo}</div>
    </div>
  );

  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold">Notas emitidas — conferência nota a nota</h3>
          <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">
            Envie os XMLs das NFS-e (padrão nacional). Cada nota é conferida pela tabela oficial da data dela: grupo IBS/CBS, CST, classificação e valores
            recalculados. CPF e nome do paciente não são guardados.
          </p>
        </div>
        {data.ok && <FiscalNotasUpload entidadeId={entidadeId} />}
      </div>

      {!data.ok ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">A conferência das notas aparece depois que a atualização do banco do módulo fiscal for aplicada.</p>
      ) : data.total === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma nota enviada ainda.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tile("notas lidas", data.total)}
            {tile("com erro ou risco", data.resumo.comErro, data.resumo.comErro ? "text-rose-700 dark:text-rose-400" : "")}
            {tile("sem o grupo IBS/CBS", data.resumo.semGrupo, data.resumo.semGrupo ? "text-amber-700 dark:text-amber-400" : "")}
            {tile("pago a mais (classificação)", brl(data.resumo.aMaiorCentavos), data.resumo.aMaiorCentavos ? "text-rose-700 dark:text-rose-400" : "")}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                  <th className="py-2 pr-3 font-medium">Nota</th>
                  <th className="py-2 pr-3 font-medium">Tomador</th>
                  <th className="py-2 pr-3 font-medium">Serviço</th>
                  <th className="py-2 pr-3 text-right font-medium">Valor</th>
                  <th className="py-2 pr-3 text-right font-medium">CBS + IBS</th>
                  <th className="py-2 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody>
                {data.notas.map((n) => (
                  <tr key={n.id} className="border-b border-slate-100 align-top dark:border-slate-800">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <div className="font-medium">{n.numero ? `nº ${n.numero}` : "—"}</div>
                      <div className="text-xs text-slate-500">{brDate(n.emissao)}</div>
                    </td>
                    <td className="py-2 pr-3">{n.tomadorTipo === "PJ" ? n.tomadorNome ?? "Empresa" : n.tomadorTipo === "PF" ? "Pessoa física" : n.tomadorTipo === "EXTERIOR" ? "Exterior" : "—"}</td>
                    <td className="py-2 pr-3">
                      <div className="line-clamp-2 max-w-[16rem]">{n.descricao ?? "—"}</div>
                      {n.cclasstrib && <div className="font-mono text-xs text-slate-500">{n.cclasstrib}</div>}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{brl(n.valorCentavos)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{brl(n.cbsIbsCentavos)}</td>
                    <td className="py-2 text-xs">
                      {n.achados.length === 0 ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">✓ Sem achado</span>
                      ) : (
                        <ul className="space-y-1">
                          {n.achados.map((a) => (
                            <li key={a.regra} className={`rounded-md px-2 py-1 ${NIVEL[a.nivel] ?? NIVEL.ALERTA}`}>
                              {a.texto}
                              {a.impactoCentavos ? ` Diferença: ${brl(a.impactoCentavos)}.` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.total > data.notas.length && <p className="text-xs text-slate-500">Mostrando as {data.notas.length} mais recentes de {data.total}.</p>}
        </>
      )}
    </section>
  );
}
