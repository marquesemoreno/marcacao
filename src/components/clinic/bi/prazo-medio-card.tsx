import { getPrazoMedio } from "@/actions/fin-prazo-medio";
import { formatCurrency } from "@/lib/format";
import { MINIMO_QUITACOES } from "@/lib/fin/prazo-medio";
import { biCard as card } from "./shared";

type Lado = Awaited<ReturnType<typeof getPrazoMedio>>["pagar"];

const brl = (centavos: number) => formatCurrency(centavos / 100);
const dias = (n: number) => `${n} ${Math.abs(n) === 1 ? "dia" : "dias"}`;
const atrasoTexto = (n: number) => (n > 0 ? `${dias(n)} depois do vencimento` : n < 0 ? `${dias(-n)} antes do vencimento` : "no vencimento");

function LadoCard({ titulo, lado, vazio }: { titulo: string; lado: Lado; vazio: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <h4 className="text-sm font-semibold">{titulo}</h4>
      {lado.quitacoes === 0 ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{vazio}</p>
      ) : lado.poucosDados ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Poucos dados: {lado.quitacoes} quitação(ões) no período. A média aparece a partir de {MINIMO_QUITACOES}.
        </p>
      ) : (
        <>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{dias(lado.prazoDias!)}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            da emissão à quitação, em média · {atrasoTexto(lado.atrasoDias!)} · {lado.quitacoes} quitações, {brl(lado.centavos)}
          </p>
          <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500">
                <th scope="col" className="pb-1 text-left font-medium">Contato</th>
                <th scope="col" className="pb-1 pl-2 text-right font-medium">Valor</th>
                <th scope="col" className="pb-1 pl-2 text-right font-medium">Prazo (dias)</th>
                <th scope="col" className="pb-1 pl-2 text-right font-medium" title="Dias depois (+) ou antes (−) do vencimento">Atraso</th>
              </tr>
            </thead>
            <tbody>
              {lado.porContato.slice(0, 8).map((c) => (
                <tr key={c.chave} className="border-t border-slate-100 dark:border-slate-800">
                  <th scope="row" className="max-w-[12rem] truncate py-1 text-left font-normal">{c.nome}</th>
                  <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{brl(c.centavos)}</td>
                  <td className="py-1 pl-2 text-right tabular-nums">{c.prazoDias}</td>
                  <td className={`py-1 pl-2 text-right tabular-nums ${c.atrasoDias! > 0 ? "text-rose-700 dark:text-rose-400" : ""}`}>
                    {c.atrasoDias! > 0 ? `+${c.atrasoDias}` : c.atrasoDias}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
}

/** Fluxo de caixa › Prazo médio real (4c), últimos 90 dias. */
export async function PrazoMedioCard({ entidadeId }: { entidadeId?: string } = {}) {
  const d = await getPrazoMedio(90, entidadeId);
  return (
    <section className={card} aria-label="Prazo médio">
      <h3 className="text-base font-semibold">Prazo médio real — últimos {d.periodo} dias</h3>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
        Média pesada pelo valor de cada quitação. Pagamento: contas a pagar do Conecta. Recebimento: contas a receber do Conecta e lotes de convênio
        (do fechamento do lote ao pagamento){d.convenioLido ? "" : " — a ponte não respondeu, convênios ficaram de fora"}.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <LadoCard titulo="Para pagar" lado={d.pagar} vazio="Nenhuma conta a pagar quitada no período." />
        <LadoCard titulo="Para receber" lado={d.receber} vazio="Nenhum recebimento quitado no período." />
      </div>
      {d.ciclo !== null && (
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">
          {d.ciclo > 0
            ? `A clínica recebe ${dias(d.ciclo)} depois de pagar: nesse intervalo, o caixa dela financia a operação.`
            : d.ciclo < 0
              ? `A clínica recebe ${dias(-d.ciclo)} antes de pagar: o prazo dos fornecedores financia a operação.`
              : "A clínica recebe e paga no mesmo prazo."}
        </p>
      )}
      <p className="mt-2 text-xs text-slate-400">Ainda não medido: atendimento particular (o sistema da clínica não manda a data em que o paciente pagou).</p>
    </section>
  );
}
