import { getContasPagar, getRecorrentes } from "@/actions/fin-titulos";
import { getCaixaEntrada } from "@/actions/fin-documentos";
import { getAuditoria } from "@/actions/fin-auditoria";
import { ContasPagarEditor } from "./contas-pagar-editor";
import { AuditoriaLancamentos } from "./auditoria-lancamentos";
import { biCard as card } from "./shared";

/** Financeiro › Contas a pagar (B2). */
export async function ContasPagarTab({ entidadeId, modo, natureza }: { entidadeId?: string; modo?: "tudo" | "caixa" | "pagar"; natureza?: "RECEBER" }) {
  // Contas a receber (2e-1): a mesma tela, sem caixa de entrada, repetições de pagar nem auditoria de despesa.
  const receber = natureza === "RECEBER";
  const [dados, caixa, recorrentes, auditoria] = await Promise.all([
    getContasPagar(entidadeId, natureza),
    modo === "pagar" || receber ? null : getCaixaEntrada(entidadeId).catch(() => null),
    modo === "caixa" || receber ? null : getRecorrentes(entidadeId).catch(() => null),
    modo === "caixa" || receber ? null : getAuditoria(entidadeId).catch(() => null),
  ]);
  if (!dados.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">As contas a pagar aparecem depois que a atualização do banco do financeiro (títulos) for aplicada.</p>
      </section>
    );
  const editor = <ContasPagarEditor dados={dados} entidadeId={entidadeId} caixa={caixa?.ok ? caixa : null} modo={modo} recorrentes={recorrentes?.ok ? recorrentes : null} />;
  if (!auditoria?.ok) return editor;
  return (
    <div className="space-y-5">
      {editor}
      <AuditoriaLancamentos achados={auditoria.achados} contagem={auditoria.contagem} />
    </div>
  );
}
