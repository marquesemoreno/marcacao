import { getOwnerCashOutlook } from "@/actions/owner-panel";
import { formatCurrency } from "@/lib/format";
import type { AgingBucket } from "@/lib/fin/aging";
import { biCard as card } from "./shared";

const brl = (centavos: number) => formatCurrency(centavos / 100);
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const tone = (centavos: number) => (centavos < 0 ? "text-rose-700 dark:text-rose-400" : "");

/** Relatórios › Financeiro: o que vem pela frente (próximas 13 semanas) e o que já venceu,
 * a partir dos títulos em aberto do sistema da clínica. */
export async function CashOutlook({ entidadeId }: { entidadeId?: string } = {}) {
  const outlook = await getOwnerCashOutlook(entidadeId);
  if (!outlook.ok) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {outlook.reason === "unavailable"
          ? "Próximas semanas e vencidos por idade aparecem quando a ponte do sistema da clínica for atualizada."
          : "Não deu para ler os títulos em aberto do sistema da clínica agora. Tente de novo em alguns minutos."}
      </p>
    );
  }

  const { semanas, aging, descartadas } = outlook;
  const receber = semanas.reduce((s, w) => s + w.receberCentavos, 0);
  const pagar = semanas.reduce((s, w) => s + w.pagarCentavos, 0);
  const pior = semanas.reduce((min, w) => (w.acumuladoCentavos < min.acumuladoCentavos ? w : min), semanas[0]);

  return (
    <>
      <section className={card} aria-labelledby="proximas-semanas">
        <h3 id="proximas-semanas" className="font-semibold">
          Próximas 13 semanas
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          O que vence a receber e a pagar de hoje até {ddmm(semanas[semanas.length - 1].fim)}, pelo sistema da clínica.
        </p>
        {receber === 0 && pagar === 0 ? (
          <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
            Nenhum título a vencer neste período no sistema da clínica. Se a clínica lança as contas só quando paga, elas não aparecem aqui.
          </p>
        ) : (
        <>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-slate-500">A receber</dt>
            <dd className="text-xl font-semibold tabular-nums">{brl(receber)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">A pagar</dt>
            <dd className="text-xl font-semibold tabular-nums">{brl(pagar)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Diferença no período</dt>
            <dd className={`text-xl font-semibold tabular-nums ${tone(receber - pagar)}`}>{brl(receber - pagar)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Pior momento</dt>
            {pior.acumuladoCentavos < 0 ? (
              <>
                <dd className={`text-xl font-semibold tabular-nums ${tone(pior.acumuladoCentavos)}`}>{brl(pior.acumuladoCentavos)}</dd>
                <dd className="text-xs text-slate-500">semana de {ddmm(pior.inicio)}</dd>
              </>
            ) : (
              <>
                <dd className="text-xl font-semibold">Sem aperto</dd>
                <dd className="text-xs text-slate-500">o acumulado não fica negativo</dd>
              </>
            )}
          </div>
        </dl>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
                <th scope="col" className="py-2 font-medium">Semana</th>
                <th scope="col" className="py-2 text-right font-medium">A receber</th>
                <th scope="col" className="py-2 text-right font-medium">A pagar</th>
                <th scope="col" className="py-2 text-right font-medium">Saldo da semana</th>
                <th scope="col" className="py-2 text-right font-medium">Acumulado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {semanas.map((w, i) => (
                <tr key={w.inicio}>
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {ddmm(w.inicio)} a {ddmm(w.fim)}
                    {i === 0 && <span className="ml-1 text-xs text-slate-500">(esta semana)</span>}
                  </th>
                  <td className="py-1.5 text-right tabular-nums">{brl(w.receberCentavos)}</td>
                  <td className="py-1.5 text-right tabular-nums">{brl(w.pagarCentavos)}</td>
                  <td className={`py-1.5 text-right tabular-nums ${tone(w.saldoCentavos)}`}>{brl(w.saldoCentavos)}</td>
                  <td className={`py-1.5 text-right font-medium tabular-nums ${tone(w.acumuladoCentavos)}`}>{brl(w.acumuladoCentavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
        )}
        <p className="mt-3 text-xs text-slate-400">
          Não entra o saldo do banco nem o que já venceu (está abaixo). Título parcelado entra inteiro no vencimento da próxima parcela em
          aberto.{descartadas > 0 && ` ${descartadas} linha(s) com dado inválido ficaram de fora.`}
        </p>
      </section>

      <section className={card} aria-labelledby="vencidos-idade">
        <h3 id="vencidos-idade" className="font-semibold">
          Vencidos por idade
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Títulos em aberto que venceram antes de hoje, dos últimos 24 meses.</p>
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          <AgingList title="A receber" buckets={aging.receber} />
          <AgingList title="A pagar" buckets={aging.pagar} />
        </div>
      </section>
    </>
  );
}

function AgingList({ title, buckets }: { title: string; buckets: AgingBucket[] }) {
  const total = buckets.reduce((s, b) => s + b.centavos, 0);
  const titulos = buckets.reduce((s, b) => s + b.titulos, 0);
  return (
    <div>
      <h4 className="text-sm font-medium">{title}</h4>
      <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {buckets.map((b) => (
          <li key={b.faixa} className="flex justify-between gap-3 py-1.5">
            <span>{b.faixa === "180+" ? "Mais de 180 dias" : `${b.faixa} dias`}</span>
            <span className="tabular-nums">
              {brl(b.centavos)} <span className="text-xs text-slate-500">· {b.titulos}</span>
            </span>
          </li>
        ))}
        <li className="flex justify-between gap-3 py-1.5 font-semibold">
          <span>Total vencido</span>
          <span className="tabular-nums">
            {brl(total)} <span className="text-xs font-normal text-slate-500">· {titulos} títulos</span>
          </span>
        </li>
      </ul>
    </div>
  );
}
