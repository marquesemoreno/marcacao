import { getContasPagar } from "@/actions/fin-titulos";
import { getCaixaEntrada } from "@/actions/fin-documentos";
import { ContasPagarEditor } from "./contas-pagar-editor";
import { biCard as card } from "./shared";

/** Financeiro › Contas a pagar (B2). */
export async function ContasPagarTab({ entidadeId }: { entidadeId?: string }) {
  const [dados, caixa] = await Promise.all([getContasPagar(entidadeId), getCaixaEntrada(entidadeId).catch(() => null)]);
  if (!dados.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">As contas a pagar aparecem depois que a atualização do banco do financeiro (títulos) for aplicada.</p>
      </section>
    );
  return <ContasPagarEditor dados={dados} entidadeId={entidadeId} caixa={caixa?.ok ? caixa : null} />;
}
