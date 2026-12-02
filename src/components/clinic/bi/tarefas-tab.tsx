import { getTarefas } from "@/actions/fin-tarefas";
import { TarefasLista } from "./tarefas-lista";
import { biCard as card } from "./shared";

/** BPO › cliente › Tarefas (Prioridade 3, item 13). */
export async function TarefasTab({ entidadeId, basePath }: { entidadeId: string; basePath: string }) {
  const d = await getTarefas(entidadeId);
  if (!d.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{d.error}</p>
      </section>
    );
  return <TarefasLista dados={d} entidadeId={entidadeId} basePath={basePath} />;
}
