import { getContasPagar, getRecorrentes } from "@/actions/fin-titulos";
import { getCaixaEntrada } from "@/actions/fin-documentos";
import { ContasPagarEditor } from "./contas-pagar-editor";
import { biCard as card } from "./shared";

/** Financeiro › Contas a pagar (B2). */
export async function ContasPagarTab({ entidadeId, modo }: { entidadeId?: string; modo?: "tudo" | "caixa" | "pagar" }) {
  const [dados, caixa, recorrentes] = await Promise.all([
    getContasPagar(entidadeId),
    modo === "pagar" ? null : getCaixaEntrada(entidadeId).catch(() => null),
    modo === "caixa" ? null : getRecorrentes(entidadeId).catch(() => null),
  ]);
  if (!dados.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">As contas a pagar aparecem depois que a atualização do banco do financeiro (títulos) for aplicada.</p>
      </section>
    );
  return <ContasPagarEditor dados={dados} entidadeId={entidadeId} caixa={caixa?.ok ? caixa : null} modo={modo} recorrentes={recorrentes?.ok ? recorrentes : null} />;
}
