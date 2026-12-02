import Link from "next/link";
import { getConciliacao } from "@/actions/fin-conciliacao";
import { ConciliacaoEditor } from "./conciliacao-editor";
import { biCard as card } from "./shared";

/** Financeiro › Conciliação (B4): extrato OFX × lançamentos, com a prova "diferença = 0". */
export async function ConciliacaoTab({ contaId, entidadeId, basePath }: { contaId?: string; entidadeId?: string; basePath: string }) {
  const dados = await getConciliacao(contaId, entidadeId);
  if (!dados.ok)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">A conciliação aparece depois que a atualização do banco do financeiro (B4) for aplicada.</p>
      </section>
    );
  if (dados.vazio)
    return (
      <section className={card}>
        <h2 className="font-semibold">Nenhuma conta bancária cadastrada</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Cadastre a conta (banco, agência, conta e o saldo do dia em que começa a usar o Conecta) para importar o extrato.{" "}
          <Link href={`${basePath}?aba=cadastros`} className="font-medium underline">
            Ir para Cadastros
          </Link>
        </p>
      </section>
    );
  return <ConciliacaoEditor dados={dados} entidadeId={entidadeId} basePath={basePath} />;
}
