import Link from "next/link";
import { Suspense } from "react";
import { getPortfolio, type PortfolioRow } from "@/actions/bpo";
import { formatCurrency } from "@/lib/format";
import type { HealthColor } from "@/lib/fin/portfolio-health";
import { biCard as card, brDate, monthLabel } from "@/components/clinic/bi/shared";

export const metadata = { title: "Carteira · BPO financeiro" };

const brl = (c: number | null) => (c === null ? "—" : formatCurrency(c / 100));
const DOT: Record<HealthColor, string> = {
  verde: "bg-emerald-500",
  amarelo: "bg-amber-400",
  vermelho: "bg-rose-500",
  cinza: "bg-slate-400",
};
const COR_NOME: Record<HealthColor, string> = { verde: "Em dia", amarelo: "Atenção", vermelho: "Agir agora", cinza: "Sem leitura" };

export default function BpoPortfolioPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Carteira</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Cada cliente lido agora do sistema dele. Os que pedem atenção aparecem primeiro.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-slate-500">Lendo os sistemas dos clientes…</p>}>
        <Portfolio />
      </Suspense>
    </div>
  );
}

async function Portfolio() {
  const { mes, rows, isAdmin } = await getPortfolio();
  if (rows.length === 0)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Nenhum cliente na carteira ainda.{" "}
          {isAdmin ? (
            <Link href="/admin/bpo" className="font-medium underline">
              Colocar clínicas na carteira
            </Link>
          ) : (
            "Peça ao administrador para colocar as clínicas na carteira do escritório."
          )}
        </p>
      </section>
    );

  const conta = (c: HealthColor) => rows.filter((r) => r.cor === c).length;
  return (
    <>
      <dl className="flex flex-wrap gap-2 text-sm">
        {(["vermelho", "amarelo", "verde", "cinza"] as const).map((c) =>
          conta(c) > 0 ? (
            <div key={c} className="flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1 dark:border-slate-800">
              <span className={`h-2.5 w-2.5 rounded-full ${DOT[c]}`} aria-hidden />
              <dt>{COR_NOME[c]}</dt>
              <dd className="font-semibold tabular-nums">{conta(c)}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <section className={card} aria-label="Clientes da carteira">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
                <th scope="col" className="py-2 font-medium">Cliente</th>
                <th scope="col" className="py-2 font-medium">O que olhar</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">Receita {monthLabel(mes)}</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">Resultado</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">Vencido a receber</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">Última baixa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <Row key={r.id} r={r} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Receita e resultado do mês fechado pela DRE do plano padrão (só contas classificadas). Vencido a receber: títulos em aberto dos últimos 24
          meses.
        </p>
      </section>
    </>
  );
}

function Row({ r }: { r: PortfolioRow }) {
  const margem = r.receitaCentavos && r.resultadoCentavos !== null && r.receitaCentavos > 0 ? r.resultadoCentavos / r.receitaCentavos : null;
  return (
    <tr className="align-top">
      <th scope="row" className="py-2.5 pr-3 text-left font-medium">
        <span className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[r.cor]}`} role="img" aria-label={COR_NOME[r.cor]} />
          <Link href={`/bpo/${r.id}`} className="hover:underline">
            {r.nome}
          </Link>
        </span>
      </th>
      <td className="py-2.5 pr-3">
        {r.alertas.length === 0 ? (
          <span className="text-slate-500">Nada pendente</span>
        ) : (
          <ul className="space-y-0.5">
            {r.alertas.map((a) => (
              <li key={a.texto} className={a.nivel === "vermelho" ? "text-rose-700 dark:text-rose-400" : a.nivel === "amarelo" ? "text-amber-800 dark:text-amber-300" : "text-slate-500"}>
                {a.texto}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td className="whitespace-nowrap py-2.5 pl-4 text-right tabular-nums">{brl(r.receitaCentavos)}</td>
      <td className={`whitespace-nowrap py-2.5 pl-4 text-right tabular-nums ${r.resultadoCentavos !== null && r.resultadoCentavos < 0 ? "text-rose-700 dark:text-rose-400" : ""}`}>
        {brl(r.resultadoCentavos)}
        {margem !== null && <span className="block text-xs text-slate-500">{(margem * 100).toFixed(1).replace(".", ",")}% da receita</span>}
      </td>
      <td className="whitespace-nowrap py-2.5 pl-4 text-right tabular-nums">{brl(r.vencidoReceberCentavos)}</td>
      <td className="whitespace-nowrap py-2.5 pl-4 text-right tabular-nums">{r.ultimaBaixa ? brDate(r.ultimaBaixa) : "—"}</td>
    </tr>
  );
}
