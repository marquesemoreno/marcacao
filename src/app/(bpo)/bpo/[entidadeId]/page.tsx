import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getPortfolioClient } from "@/actions/bpo";
import { DreTab } from "@/components/clinic/bi/dre-tab";
import { CruzamentoTab } from "@/components/clinic/bi/cruzamento-tab";
import { ConveniosTab } from "@/components/clinic/bi/convenios-tab";
import { PrecificacaoTab } from "@/components/clinic/bi/precificacao-tab";
import { BalancoTab } from "@/components/clinic/bi/balanco-tab";
import { FinanceTab } from "@/components/clinic/bi/finance-tab";
import { FiscalTab } from "@/components/clinic/bi/fiscal-tab";
import { FiscalNotas } from "@/components/clinic/bi/fiscal-notas";
import { CadastrosTab } from "@/components/clinic/bi/cadastros-tab";
import { ContasPagarTab } from "@/components/clinic/bi/contas-pagar-tab";
import { ConciliacaoTab } from "@/components/clinic/bi/conciliacao-tab";
import { biCard as card } from "@/components/clinic/bi/shared";
import { RelatorioConsultor } from "@/components/clinic/bi/relatorio-consultor";
import { TarefasTab } from "@/components/clinic/bi/tarefas-tab";
import { TravaGestao } from "@/components/clinic/bi/trava-gestao";
import { getTravaGestao } from "@/actions/fin-trava-gestao";

export const metadata = { title: "Cliente · BPO financeiro" };
/** Caixa de entrada do financeiro lê foto/PDF pela IA dentro da server action (B3). */
export const maxDuration = 60;

/** Um cliente da carteira: as mesmas abas DRE e Financeiro da gestão da clínica, lidas pelo
 * escritório (acesso conferido por fin-access em cada leitura). */
export default async function BpoClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ entidadeId: string }>;
  searchParams: Promise<{ aba?: string; mes?: string; meses?: string; abc?: string; conta?: string; arbitrado?: string }>;
}) {
  const { entidadeId } = await params;
  const sp = await searchParams;
  const cliente = await getPortfolioClient(entidadeId).catch(() => null);
  if (!cliente) notFound();
  const trava = await getTravaGestao(entidadeId).catch(() => null);

  // Sem fonte de dados (ex.: filial com CNPJ próprio), só os Cadastros fazem sentido.
  const abas = cliente.temSistema ? ["dre", "cruzamento", "convenios", "precificacao", "balanco", "financeiro", "pagar", "conciliacao", "notas", "fiscal", "cadastros", "tarefas", "relatorio"] : ["pagar", "conciliacao", "balanco", "cadastros", "tarefas", "relatorio"];
  const aba = sp.aba && abas.includes(sp.aba) ? sp.aba : abas[0];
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
      <div className="print:hidden">
        <Link href="/bpo" className="text-xs font-medium text-slate-500 hover:underline">
          ← Carteira
        </Link>
        <h1 className="text-xl font-semibold">{cliente.nome}</h1>
        {trava && <TravaGestao entidadeId={cliente.id} travada={trava.travada} podeMudar={trava.podeMudar} />}
      </div>
      {!cliente.temSistema && (
        <section className={`${card} print:hidden`}>
          <p className="text-sm text-slate-600 dark:text-slate-400">Este cliente ainda não tem fonte de dados lida pelo Conecta. Contas a pagar e cadastros já podem ser feitos.</p>
        </section>
      )}
      <nav aria-label="Abas do cliente" className="flex flex-wrap gap-1 print:hidden">
        {cliente.temSistema && (
          <>
            {tab("dre", "DRE")}
            {tab("cruzamento", "Cruzamento")}
            {tab("convenios", "Convênios")}
            {tab("precificacao", "Precificação")}
            {tab("financeiro", "Financeiro")}
            {tab("notas", "Notas fiscais")}
            {tab("fiscal", "Fiscal")}
          </>
        )}
        {tab("pagar", "Contas a pagar")}
        {tab("conciliacao", "Conciliação")}
        {tab("balanco", "Balanço")}
        {tab("cadastros", "Cadastros")}
        {tab("tarefas", "Tarefas")}
        {tab("relatorio", "Relatório")}
      </nav>
      <Suspense key={`${aba}-${sp.mes ?? ""}-${sp.meses ?? ""}-${sp.abc ?? ""}-${sp.conta ?? ""}`} fallback={<p className="text-sm text-slate-500">Lendo…</p>}>
        {aba === "relatorio" ? (
          <RelatorioConsultor cliente={cliente.nome} month={sp.mes} entidadeId={scope.entidadeId} basePath={basePath} />
        ) : aba === "tarefas" ? (
          <TarefasTab entidadeId={scope.entidadeId} basePath={basePath} />
        ) : aba === "pagar" ? (
          <ContasPagarTab entidadeId={scope.entidadeId} />
        ) : aba === "conciliacao" ? (
          <ConciliacaoTab entidadeId={scope.entidadeId} contaId={sp.conta} basePath={basePath} />
        ) : aba === "cadastros" ? (
          <CadastrosTab entidadeId={scope.entidadeId} />
        ) : aba === "dre" ? (
          <DreTab month={sp.mes} meses={sp.meses} abc={sp.abc} arbitrado={sp.arbitrado === "1"} scope={scope} />
        ) : aba === "balanco" ? (
          <BalancoTab scope={scope} />
        ) : aba === "precificacao" ? (
          <PrecificacaoTab scope={scope} />
        ) : aba === "cruzamento" ? (
          <CruzamentoTab month={sp.mes} scope={scope} />
        ) : aba === "convenios" ? (
          <ConveniosTab scope={scope} />
        ) : aba === "fiscal" ? (
          <FiscalTab scope={scope} />
        ) : aba === "notas" ? (
          <FiscalNotas entidadeId={scope.entidadeId} />
        ) : (
          <FinanceTab month={sp.mes} scope={scope} />
        )}
      </Suspense>
    </div>
  );
}
