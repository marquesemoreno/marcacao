import { getFichaFiscal } from "@/actions/fin-fiscal";
import { FiscalEditor } from "./fiscal-editor";
import { FiscalNotas } from "./fiscal-notas";
import { biCard as card, brDate, type FinScope } from "./shared";

/** Relatórios › Fiscal (reforma tributária, F2): a ficha fiscal de cada serviço conferida contra
 * as tabelas oficiais da Receita. Mostra onde a clínica paga a mais ou corre risco. */
export async function FiscalTab({ scope }: { scope?: FinScope }) {
  const data = await getFichaFiscal(scope?.entidadeId);
  const head = (
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">Fiscal — ficha de cada serviço</h2>
      <p className="max-w-3xl text-xs text-slate-500 dark:text-slate-400">
        Na nota fiscal da reforma (CBS e IBS), cada serviço leva o código NBS, o item da lista do ISS e a classificação tributária (cClassTrib).
        Serviço de saúde tem 60% de redução (200029); cadastrado com outro código, a clínica paga a mais.
      </p>
    </div>
  );

  if (!data.ok) {
    return (
      <div className="space-y-5">
        {head}
        <section className={card}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {data.reason === "migration"
              ? "A ficha fiscal aparece depois que a atualização do banco do módulo fiscal for aplicada."
              : "As tabelas oficiais da Receita ainda não foram carregadas."}
          </p>
        </section>
      </div>
    );
  }

  const { linhas } = data;
  const conferidos = linhas.filter((l) => l.salvo && l.achados.length === 0).length;
  const aMaior = linhas.filter((l) => l.achados.some((a) => a.regra === "PAGANDO_A_MAIOR")).length;
  const risco = linhas.filter((l) => l.achados.some((a) => a.nivel === "RISCO")).length;
  const outros = linhas.filter((l) => l.achados.length > 0).length - aMaior - risco;
  const semFicha = linhas.filter((l) => !l.salvo).length;
  const tile = (rotulo: string, valor: number, tom = "") => (
    <div className="rounded-xl bg-white/60 px-4 py-3 dark:bg-white/5">
      <div className={`text-2xl font-semibold tabular-nums ${tom}`}>{valor}</div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{rotulo}</div>
    </div>
  );

  return (
    <div className="space-y-5">
      {head}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {tile("conferidos sem problema", conferidos, "text-emerald-700 dark:text-emerald-400")}
        {tile("pagando a mais", aMaior, aMaior ? "text-rose-700 dark:text-rose-400" : "")}
        {tile("risco de autuação", risco, risco ? "text-amber-700 dark:text-amber-400" : "")}
        {tile("outros ajustes", Math.max(0, outros))}
        {tile("sem ficha", semFicha)}
      </div>
      <section className={card}>
        {linhas.length === 0 ? (
          <p className="text-sm text-slate-500">A clínica ainda não tem procedimentos cadastrados.</p>
        ) : (
          <FiscalEditor linhas={linhas} opcoes={data.opcoes} entidadeId={scope?.entidadeId} />
        )}
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Tabelas oficiais da Receita {data.versao.codigo} de {brDate(data.versao.publicadaEm)}, conferidas na data de hoje. O valor &quot;a mais&quot; usa a alíquota
          de teste de 2026 ({(data.aliquotaRefBp / 100).toLocaleString("pt-BR")}%); a partir de 2027 a CBS vai para a alíquota cheia e a diferença cresce
          muitas vezes. Sugestões vêm do nome e do código TUSS: confira antes de salvar. Mudança de regime ou de código na prefeitura: confirme com o contador.
        </p>
      </section>
      <FiscalNotas entidadeId={scope?.entidadeId} />
    </div>
  );
}
