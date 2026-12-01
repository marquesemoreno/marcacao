import { getCadastros } from "@/actions/fin-cadastros";
import { CadastrosEditor } from "./cadastros-editor";
import { biCard as card } from "./shared";

/** Financeiro › Cadastros (B1): centros de custo, contas, contrapartes, filiais e papéis do plano. */
export async function CadastrosTab({ entidadeId }: { entidadeId?: string }) {
  const dados = await getCadastros(entidadeId);
  if (!dados.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">Os cadastros aparecem depois que a atualização do banco do financeiro (cadastros) for aplicada.</p>
      </section>
    );
  return <CadastrosEditor dados={dados} entidadeId={entidadeId} />;
}
