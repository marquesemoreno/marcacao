import { getConvenios } from "@/actions/fin-convenios";
import { formatBRL } from "@/lib/fin/money";
import { GUIA_NAO_ENVIADA_DIAS } from "@/lib/fin/convenios";
import { daysBetween } from "@/lib/fin/open-items";
import { BridgeProblem, biCard as card, brDate, type FinScope } from "./shared";

const brl = (c: number) => (c ? formatBRL(c) : "—");
const alerta = (c: number) => (c ? "font-medium text-rose-700 dark:text-rose-400" : "text-slate-400");
const th = "py-2 pr-3 text-right font-medium";
const td = "py-2 pr-3 text-right tabular-nums";

/** Financeiro › Convênios (plano docs/plano-glosa-convenios.md): atraso, glosa e guia não enviada. */
export async function ConveniosTab({ scope }: { scope?: FinScope }) {
  const d = await getConvenios(scope?.entidadeId);
  if (d.status !== "ok") return <BridgeProblem title="Convênios" reason={d.status === "sem_ponte" ? "unavailable" : "error"} />;
  const { lotes, faturamento } = d;
  const glosa = lotes.convenios.reduce((t, c) => t + c.glosaInformadaCentavos, 0);
  const aMenos = lotes.convenios.reduce((t, c) => t + c.pagoAMenosCentavos, 0);
  const cartoes: [string, number, string][] = [
    ["Lotes atrasados", lotes.totais.atrasadoCentavos, "vencidos e sem pagamento lançado"],
    ["Guias não enviadas", faturamento.totais.naoEnviadasCentavos, `${faturamento.totais.naoEnviadas} guias sem lote há mais de ${GUIA_NAO_ENVIADA_DIAS} dias`],
    ["Glosa no mês", lotes.totais.perdaNoPeriodoCentavos, "glosa + pago a menos nos lotes pagos este mês"],
  ];
  return (
    <div className="space-y-5">
      <section className="grid gap-4 sm:grid-cols-3" aria-label="Totais">
        {cartoes.map(([titulo, valor, detalhe]) => (
          <div key={titulo} className={card}>
            <p className="text-xs text-slate-500 dark:text-slate-400">{titulo}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{formatBRL(valor)}</p>
            <p className="text-xs text-slate-500">{detalhe}</p>
          </div>
        ))}
      </section>

      <section className={card} aria-labelledby="conv-lotes">
        <h3 id="conv-lotes" className="font-semibold">
          Lotes por convênio
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Lotes fechados desde {brDate(d.desde)}. Atraso contado do vencimento do lote. Lote antigo sem pagamento pode ser dívida ou pagamento não baixado: confira com a faturista.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[52rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                <th className="py-2 pr-3 font-medium">Convênio</th>
                <th className={th}>No prazo</th>
                <th className={th}>1–30 dias</th>
                <th className={th}>31–60</th>
                <th className={th}>61–90</th>
                <th className={th}>+90</th>
                <th className={th}>Glosa lançada</th>
                <th className={th}>Pago a menos</th>
                <th className="py-2 text-right font-medium">% de perda</th>
              </tr>
            </thead>
            <tbody>
              {lotes.convenios.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-3 text-slate-500">
                    Nenhum lote de convênio no período.
                  </td>
                </tr>
              )}
              {lotes.convenios.map((c) => (
                <tr key={c.convenio} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3">{c.convenio}</td>
                  <td className={td}>{brl(c.noPrazoCentavos)}</td>
                  {c.faixas.map((f) => (
                    <td key={f.faixa} className={`${td} ${alerta(f.centavos)}`}>
                      {brl(f.centavos)}
                    </td>
                  ))}
                  <td className={td}>{brl(c.glosaInformadaCentavos)}</td>
                  <td className={`${td} ${alerta(c.pagoAMenosCentavos)}`}>{brl(c.pagoAMenosCentavos)}</td>
                  <td className="py-2 text-right tabular-nums">{c.perdaPct == null ? "—" : `${c.perdaPct.toLocaleString("pt-BR")}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Nos lotes pagos: glosa lançada {formatBRL(glosa)}; pago a menos sem glosa lançada (provável glosa) {formatBRL(aMenos)}.
        </p>
      </section>

      <section className={card} aria-labelledby="conv-guias">
        <h3 id="conv-guias" className="font-semibold">
          Guias que não foram para lote
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Guia de convênio com valor e sem lote. Com mais de {GUIA_NAO_ENVIADA_DIAS} dias do atendimento, provavelmente não foi enviada. &quot;Chegou sem guia&quot; é o paciente de convênio com a chegada registrada e nenhuma guia dele de 3 dias antes a 7 depois.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                <th className="py-2 pr-3 font-medium">Convênio</th>
                <th className={th}>Não enviadas</th>
                <th className={th}>Valor</th>
                <th className={th}>Mais antiga</th>
                <th className={th}>Aguardando lote</th>
                <th className="py-2 text-right font-medium">Chegou sem guia</th>
              </tr>
            </thead>
            <tbody>
              {faturamento.convenios.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-3 text-slate-500">
                    Nenhuma guia fora de lote.
                  </td>
                </tr>
              )}
              {faturamento.convenios.map((c) => (
                <tr key={c.convenio} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3">{c.convenio}</td>
                  <td className={td}>{c.naoEnviadas || "—"}</td>
                  <td className={`${td} ${alerta(c.naoEnviadasCentavos)}`}>{brl(c.naoEnviadasCentavos)}</td>
                  <td className={td}>{brDate(c.maisAntiga)}</td>
                  <td className={td}>{c.aguardando ? `${c.aguardando} · ${formatBRL(c.aguardandoCentavos)}` : "—"}</td>
                  <td className="py-2 text-right tabular-nums">{c.chegouSemGuia || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">SUS pode ser faturado por outro caminho (BPA) e aparecer aqui sem ser esquecimento.</p>
        {faturamento.convenios.some((c) => c.guias.length + c.chegadas.length > 0) && (
          <div className="mt-4 space-y-2">
            <p className="text-sm font-medium">Lista para a faturista</p>
            {faturamento.convenios
              .filter((c) => c.guias.length + c.chegadas.length > 0)
              .map((c) => (
                <details key={c.convenio} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
                  <summary className="cursor-pointer text-sm">
                    {c.convenio} — {c.guias.length} {c.guias.length === 1 ? "guia" : "guias"}
                    {c.chegadas.length > 0 && ` · ${c.chegadas.length} sem guia`}
                  </summary>
                  <table className="mt-2 w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                        <th className="py-1 pr-3 font-medium">O quê</th>
                        <th className="py-1 pr-3 font-medium">Data</th>
                        <th className="py-1 pr-3 font-medium">Nº no sistema</th>
                        <th className="py-1 pr-3 text-right font-medium">Valor</th>
                        <th className="py-1 text-right font-medium">Dias</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.guias.map((g, i) => (
                        <tr key={`g${g.numero ?? i}`} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="py-1 pr-3">Guia sem lote</td>
                          <td className="py-1 pr-3 tabular-nums">{brDate(g.data)}</td>
                          <td className="py-1 pr-3 tabular-nums">{g.numero ?? "—"}</td>
                          <td className="py-1 pr-3 text-right tabular-nums">{formatBRL(g.centavos)}</td>
                          <td className="py-1 text-right tabular-nums">{daysBetween(g.data, d.hoje)}</td>
                        </tr>
                      ))}
                      {c.chegadas.map((m, i) => (
                        <tr key={`m${m.numero ?? i}`} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="py-1 pr-3">Chegou sem guia</td>
                          <td className="py-1 pr-3 tabular-nums">{brDate(m.data)}</td>
                          <td className="py-1 pr-3 tabular-nums">{m.numero == null ? "—" : `marcação ${m.numero}`}</td>
                          <td className="py-1 pr-3 text-right">—</td>
                          <td className="py-1 text-right tabular-nums">{daysBetween(m.data, d.hoje)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              ))}
            <p className="text-xs text-slate-500">O número é o da guia (ou da marcação) no sistema da clínica. Nome do paciente não sai do sistema da clínica.</p>
          </div>
        )}
      </section>
    </div>
  );
}
