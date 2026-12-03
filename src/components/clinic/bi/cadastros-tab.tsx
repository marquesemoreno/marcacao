import { getCadastros } from "@/actions/fin-cadastros";
import { getObrigatorias } from "@/actions/fin-obrigatorias";
import { CadastrosEditor } from "./cadastros-editor";
import { ContasObrigatorias } from "./contas-obrigatorias";
import { RegimeTributario } from "./regime-tributario";
import { biCard as card } from "./shared";

/** Financeiro › Cadastros (B1): centros de custo, contas, contrapartes, filiais e papéis do plano. */
export async function CadastrosTab({ entidadeId }: { entidadeId?: string }) {
  const [dados, obrigatorias] = await Promise.all([getCadastros(entidadeId), getObrigatorias(entidadeId)]);
  if (!dados.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">Os cadastros aparecem depois que a atualização do banco do financeiro (cadastros) for aplicada.</p>
      </section>
    );
  return (
    <div className="space-y-5">
      <RegimeTributario regime={dados.entidade.regimeTributario} podeEditar={dados.podeEditarRegime} entidadeId={entidadeId} />
      <CadastrosEditor dados={dados} entidadeId={entidadeId} />
      {obrigatorias.ok ? (
        <ContasObrigatorias dados={obrigatorias} entidadeId={entidadeId} />
      ) : (
        <section className={card} id="obrigatorias">
          <h3 className="text-base font-semibold">Contas obrigatórias</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Aparecem depois que a atualização do banco (contas obrigatórias) for aplicada.</p>
        </section>
      )}
    </div>
  );
}
