import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getPortfolioClient } from "@/actions/bpo";
import { DreTab } from "@/components/clinic/bi/dre-tab";
import { FinanceTab } from "@/components/clinic/bi/finance-tab";
import { FiscalTab } from "@/components/clinic/bi/fiscal-tab";
import { FiscalNotas } from "@/components/clinic/bi/fiscal-notas";
import { biCard as card } from "@/components/clinic/bi/shared";

export const metadata = { title: "Cliente · BPO financeiro" };

/** Um cliente da carteira: as mesmas abas DRE e Financeiro da gestão da clínica, lidas pelo
 * escritório (acesso conferido por fin-access em cada leitura). */
export default async function BpoClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ entidadeId: string }>;
  searchParams: Promise<{ aba?: string; mes?: string; meses?: string }>;
}) {
  const { entidadeId } = await params;
  const sp = await searchParams;
  const cliente = await getPortfolioClient(entidadeId).catch(() => null);
  if (!cliente) notFound();

  const aba = sp.aba === "financeiro" || sp.aba === "fiscal" || sp.aba === "notas" ? sp.aba : "dre";
  const basePath = `/bpo/${cliente.id}`;
  const scope = { entidadeId: cliente.id, basePath };
  const tab = (key: string, label: string) => (
    <Link
      href={`${basePath}?aba=${key}`}
      aria-current={aba === key ? "page" : undefined}
      className={`rounded-full px-4 py-1.5 text-sm font-medium ${aba === key ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-5">
      <div>
        <Link href="/bpo" className="text-xs font-medium text-slate-500 hover:underline">
          ← Carteira
        </Link>
        <h1 className="text-xl font-semibold">{cliente.nome}</h1>
      </div>
      {!cliente.temSistema ? (
        <section className={card}>
          <p className="text-sm text-slate-600 dark:text-slate-400">Este cliente ainda não tem fonte de dados lida pelo Conecta.</p>
        </section>
      ) : (
        <>
          <nav aria-label="Abas do cliente" className="flex gap-1">
            {tab("dre", "DRE")}
            {tab("financeiro", "Financeiro")}
            {tab("notas", "Notas fiscais")}
            {tab("fiscal", "Fiscal")}
          </nav>
          <Suspense key={`${aba}-${sp.mes ?? ""}-${sp.meses ?? ""}`} fallback={<p className="text-sm text-slate-500">Lendo o sistema da clínica…</p>}>
            {aba === "dre" ? (
              <DreTab month={sp.mes} meses={sp.meses} scope={scope} />
            ) : aba === "fiscal" ? (
              <FiscalTab scope={scope} />
            ) : aba === "notas" ? (
              <FiscalNotas entidadeId={scope.entidadeId} />
            ) : (
              <FinanceTab month={sp.mes} scope={scope} />
            )}
          </Suspense>
        </>
      )}
    </div>
  );
}
