import { ManagerOnly, currentUserIsManager } from "@/components/clinic/manager-only";
import { getAprovacoesPendentes } from "@/actions/fin-titulos";
import { AprovarLista } from "./aprovar-lista";

export const metadata = { title: "Aprovar pagamentos" };
export const dynamic = "force-dynamic";

/** Portal da gestão (celular primeiro): contas que o escritório lançou e esperam aprovação. */
export default async function AprovarPage() {
  if (!(await currentUserIsManager())) return <ManagerOnly />;
  const dados = await getAprovacoesPendentes();
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Aprovar pagamentos</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Confira quem, quanto e quando. Rejeitar devolve ao escritório com o motivo.</p>
      </header>
      {!dados.ok ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">Disponível depois que a atualização do banco do financeiro (títulos) for aplicada.</p>
      ) : (
        <AprovarLista titulos={dados.titulos} />
      )}
    </main>
  );
}
