import { getCaixaDiario } from "@/actions/fin-fluxo";
import { formatBRL } from "@/lib/fin/money";
import { biCard as card, monthLabel } from "./shared";

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const tom = (c: number) => (c < 0 ? "text-rose-700 dark:text-rose-400" : "");

/** Fluxo de caixa › dia a dia (Fatia 4e): só o que passou pelos bancos do Conecta. */
export async function CaixaDiario({ month, entidadeId }: { month: string; entidadeId?: string }) {
  const data = await getCaixaDiario(month, entidadeId);
  if (!data.ok) return null;
  const semana = data.porDiaSemana.filter((d) => d.dias > 0).sort((a, b) => ((a.diaSemana + 6) % 7) - ((b.diaSemana + 6) % 7));
  const maisSai = data.dias.length > 0 ? [...semana].sort((a, b) => b.saiuMedioCentavos - a.saiuMedioCentavos)[0] : null;
  return (
    <section className={card} aria-labelledby="caixa-diario">
      <h3 id="caixa-diario" className="font-semibold">
        Caixa dia a dia — {monthLabel(data.mes)}
      </h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Entradas e saídas nos bancos lançados no Conecta (baixas, tarifas e extrato). Transferência entre contas não entra.</p>
      {data.dias.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Ainda não medido: nenhum movimento de banco no Conecta neste mês. Importe o extrato ou dê baixa nas contas.</p>
      ) : (
        <>
          {maisSai && maisSai.saiuMedioCentavos > 0 && (
            <p className="mt-3 text-sm">
              Em média, <strong>{SEMANA[maisSai.diaSemana]}</strong> é o dia que mais sai dinheiro ({formatBRL(maisSai.saiuMedioCentavos)} por dia).
            </p>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Média por dia da semana</caption>
              <thead className="text-xs text-slate-500">
                <tr>
                  <th scope="col" className="py-1 text-left font-normal">Dia da semana</th>
                  <th scope="col" className="py-1 text-right font-normal">Entra (média)</th>
                  <th scope="col" className="py-1 text-right font-normal">Sai (média)</th>
                </tr>
              </thead>
              <tbody>
                {semana.map((d) => (
                  <tr key={d.diaSemana} className="border-t border-slate-100 dark:border-slate-800">
                    <th scope="row" className="py-1 text-left font-normal capitalize">{SEMANA[d.diaSemana]}</th>
                    <td className="py-1 text-right tabular-nums">{formatBRL(d.entrouMedioCentavos)}</td>
                    <td className="py-1 text-right tabular-nums">{formatBRL(d.saiuMedioCentavos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium">Ver dia a dia ({data.dias.length} dias com movimento)</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th scope="col" className="py-1 text-left font-normal">Dia</th>
                    <th scope="col" className="py-1 text-right font-normal">Entrou</th>
                    <th scope="col" className="py-1 text-right font-normal">Saiu</th>
                    <th scope="col" className="py-1 text-right font-normal">Saldo do dia</th>
                    <th scope="col" className="py-1 text-right font-normal">Acumulado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.dias.map((d) => (
                    <tr key={d.data} className="border-t border-slate-100 dark:border-slate-800">
                      <th scope="row" className="whitespace-nowrap py-1 text-left font-normal">
                        {d.data.slice(8, 10)}/{d.data.slice(5, 7)} <span className="text-slate-400">{SEMANA[d.diaSemana].slice(0, 3)}</span>
                      </th>
                      <td className="py-1 text-right tabular-nums">{formatBRL(d.entrouCentavos)}</td>
                      <td className="py-1 text-right tabular-nums">{formatBRL(d.saiuCentavos)}</td>
                      <td className={`py-1 text-right tabular-nums ${tom(d.saldoCentavos)}`}>{formatBRL(d.saldoCentavos)}</td>
                      <td className={`py-1 text-right tabular-nums ${tom(d.acumuladoCentavos)}`}>{formatBRL(d.acumuladoCentavos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
