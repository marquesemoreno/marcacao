import { getRelatorioConsultor } from "@/actions/fin-relatorio";
import { PrintButton } from "@/components/admin/print-button";
import { formatBRL } from "@/lib/fin/money";
import type { Abertos } from "@/lib/fin/relatorio";
import { MonthPicker, biCard, brDate, monthLabel } from "./shared";

const card = `${biCard} break-inside-avoid`;
const num = "whitespace-nowrap py-2 pl-4 text-right tabular-nums";
const tom = (c: number) => (c < 0 ? "text-rose-700 dark:text-rose-400" : "");

/** Carteira › cliente › Relatório: o mês numa página, para o consultor ler antes da conversa. */
export async function RelatorioConsultor({ cliente, month, entidadeId, basePath }: { cliente: string; month?: string; entidadeId: string; basePath: string }) {
  const r = await getRelatorioConsultor(entidadeId, month);
  const { resultado: res, erp, fechamento: f } = r;
  return (
    <article className="space-y-5 print:[zoom:0.75]">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">
            <span className="hidden print:inline">{cliente} · </span>Relatório de {monthLabel(r.mes)}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {!f.ok ? "Fechamento ainda não disponível." : f.fechado ? `Mês fechado${f.por ? ` por ${f.por}` : ""}${f.em ? ` em ${brDate(f.em)}` : ""}.` : "Mês ainda não fechado: os números podem mudar."} Lido em {brDate(r.hoje)}.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <MonthPicker aba="relatorio" month={r.mes} basePath={basePath} />
          <PrintButton />
        </div>
      </header>

      <section className={card} aria-labelledby="rel-resultado">
        <h3 id="rel-resultado" className="font-semibold">Resultado</h3>
        {res.ok ? (
          <>
            <Tabela colunas={[monthLabel(r.mes), monthLabel(res.anteriorMes), "Diferença"]}>
              {(
                [
                  ["Faturamento", "faturamentoCentavos"],
                  ["Gasto variável", "variavelCentavos"],
                  ["Gasto fixo", "fixoCentavos"],
                  ["Lucro operacional", "operacionalCentavos"],
                ] as const
              ).map(([nome, k]) => (
                <tr key={k}>
                  <th scope="row" className="py-2 text-left font-normal">{nome}</th>
                  <td className={`${num} font-semibold ${tom(res.atual[k])}`}>{formatBRL(res.atual[k])}</td>
                  <td className={num}>{res.anterior ? formatBRL(res.anterior[k]) : "sem dado"}</td>
                  <td className={num}>{res.anterior ? formatBRL(res.atual[k] - res.anterior[k]) : "—"}</td>
                </tr>
              ))}
            </Tabela>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Gasto variável: deduções e custos diretos. Gasto fixo: despesas operacionais. Lucro operacional antes do resultado financeiro e do IR.
              {res.semClassificacao > 0 && ` Fora da conta: ${res.semClassificacao} conta(s) do sistema ainda sem classificação na DRE.`}
            </p>
            {res.parecer.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
                {res.parecer.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <SemDado>{res.motivo === "SEM_SISTEMA" ? "Sem dado: este cliente não tem sistema conectado para montar a DRE." : "Não consegui ler o resultado agora. Tente de novo em instantes."}</SemDado>
        )}
      </section>

      <section className={card} aria-labelledby="rel-caixa">
        <h3 id="rel-caixa" className="font-semibold">Caixa dos últimos 6 meses</h3>
        <Tabela colunas={["Entrou", "Saiu", "Resultado"]}>
          {r.caixa.map((c) => (
            <tr key={c.mes} className={c.mes === r.mes ? "font-semibold" : ""}>
              <th scope="row" className={`py-2 text-left ${c.mes === r.mes ? "" : "font-normal"}`}>{monthLabel(c.mes)}</th>
              <td className={num}>{formatBRL(c.entrouCentavos)}</td>
              <td className={num}>{formatBRL(c.saiuCentavos)}</td>
              <td className={`${num} ${tom(c.saldoCentavos)}`}>{formatBRL(c.saldoCentavos)}</td>
            </tr>
          ))}
        </Tabela>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Pelos bancos lançados no Conecta, sem transferência entre contas.</p>
      </section>

      <section className={card} aria-labelledby="rel-contas">
        <h3 id="rel-contas" className="font-semibold">Contas a pagar e a receber</h3>
        <p className="mt-1 text-sm">
          Em {monthLabel(r.mes)}, pelo Conecta: <b className="tabular-nums">{formatBRL(r.baixado.pagoCentavos)}</b> pagos e <b className="tabular-nums">{formatBRL(r.baixado.recebidoCentavos)}</b> recebidos.
        </p>
        <Tabela colunas={["Em aberto hoje", "Atrasado hoje"]}>
          <LinhaAbertos nome="A pagar, no Conecta" a={r.conecta.pagar} />
          <LinhaAbertos nome="A receber, no Conecta" a={r.conecta.receber} />
          {erp.situacao === "OK" && (
            <>
              <LinhaAbertos nome="A pagar, no sistema da clínica" a={erp.pagar} />
              <LinhaAbertos nome="A receber, no sistema da clínica" a={erp.receber} />
            </>
          )}
        </Tabela>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Em aberto e atrasado são de hoje, não do mês escolhido, e incluem conta esperando aprovação.
          {erp.situacao === "OK" && " As duas fontes ficam separadas: não some uma com a outra."}
          {erp.situacao === "FALHOU" && " O sistema da clínica não respondeu: os valores dele ficaram de fora."}
        </p>
      </section>
    </article>
  );
}

function Tabela({ colunas, children }: { colunas: string[]; children: React.ReactNode }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <td />
            {colunas.map((c) => (
              <th key={c} scope="col" className="py-2 pl-4 text-right font-medium">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{children}</tbody>
      </table>
    </div>
  );
}

function LinhaAbertos({ nome, a }: { nome: string; a: Abertos }) {
  const celula = (centavos: number, n: number) => (
    <>
      {formatBRL(centavos)}
      <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{n} {n === 1 ? "conta" : "contas"}</span>
    </>
  );
  return (
    <tr className="align-top">
      <th scope="row" className="py-2 text-left font-normal">{nome}</th>
      <td className={num}>{celula(a.centavos, a.quantidade)}</td>
      <td className={`${num} ${a.atrasadas ? "font-semibold text-rose-700 dark:text-rose-400" : ""}`}>{celula(a.atrasadoCentavos, a.atrasadas)}</td>
    </tr>
  );
}

const SemDado = ({ children }: { children: React.ReactNode }) => <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{children}</p>;
