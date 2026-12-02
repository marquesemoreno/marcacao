import { ManagerOnly, currentUserCan } from "@/components/clinic/manager-only";
import { getAprovacoesPendentes } from "@/actions/fin-titulos";
import { getResumoFinanceiro } from "@/actions/fin-resumo";
import { FinanceiroShell } from "@/components/clinic/financeiro/financeiro-shell";
import { AprovarLista } from "./aprovar-lista";

export const metadata = { title: "Aprovar pagamentos" };
export const dynamic = "force-dynamic";

/** Portal da gestão (celular primeiro): contas que o escritório lançou e esperam aprovação. */
export default async function AprovarPage() {
  if (!(await currentUserCan("financeiro"))) return <ManagerOnly />;
  const [dados, resumo] = await Promise.all([getAprovacoesPendentes(), getResumoFinanceiro().catch(() => null)]);
  const contadores = resumo?.ok ? { caixa: resumo.caixa.paraLancar + resumo.caixa.aguardandoInfo, aprovar: resumo.aprovacao.quantidade } : undefined;
  return (
    <FinanceiroShell ativa="aprovar" titulo="Aprovar pagamentos" subtitulo="Confira quem, quanto e quando. Rejeitar devolve ao escritório com o motivo." contadores={contadores}>
      <div className="max-w-xl">
        {!dados.ok ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">Disponível depois que a atualização do banco do financeiro (títulos) for aplicada.</p>
        ) : (
          <AprovarLista titulos={dados.titulos} />
        )}
      </div>
    </FinanceiroShell>
  );
}
