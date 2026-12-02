import { getBalanco } from "@/actions/fin-balanco";
import { BalancoEditor } from "./balanco-editor";
import { biCard as card, type FinScope } from "./shared";

/** Relatórios › Balanço (Prioridade 3, item 16). */
export async function BalancoTab({ scope }: { scope?: FinScope }) {
  const d = await getBalanco(scope?.entidadeId);
  if (!d.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{d.error}</p>
      </section>
    );
  return <BalancoEditor dados={d} entidadeId={scope?.entidadeId} />;
}
