import { getPrecificacao } from "@/actions/fin-precificacao";
import { PrecificacaoEditor } from "./precificacao-editor";
import { biCard as card, type FinScope } from "./shared";

/** Relatórios › Precificação (Prioridade 3, item 17). */
export async function PrecificacaoTab({ scope }: { scope?: FinScope }) {
  const d = await getPrecificacao(scope?.entidadeId);
  if (!d.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{d.error}</p>
      </section>
    );
  return <PrecificacaoEditor dados={d} entidadeId={scope?.entidadeId} />;
}
