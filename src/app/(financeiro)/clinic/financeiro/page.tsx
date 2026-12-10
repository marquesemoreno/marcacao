import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ManagerOnly, currentUserCan } from "@/components/clinic/manager-only";
import { FinanceiroShell } from "@/components/clinic/financeiro/financeiro-shell";
import { FIN_BASE, SECOES_FIN, type SecaoFin } from "@/components/clinic/financeiro/secoes";
import { FinanceiroInicio } from "@/components/clinic/financeiro/inicio";
import { PastaMes } from "@/components/clinic/financeiro/pasta-mes";
import { getResumoFinanceiro } from "@/actions/fin-resumo";
import { ContasPagarTab } from "@/components/clinic/bi/contas-pagar-tab";
import { FinanceTab } from "@/components/clinic/bi/finance-tab";
import { DreTab } from "@/components/clinic/bi/dre-tab";
import { CruzamentoTab } from "@/components/clinic/bi/cruzamento-tab";
import { ConveniosTab } from "@/components/clinic/bi/convenios-tab";
import { PrecificacaoTab } from "@/components/clinic/bi/precificacao-tab";
import { BalancoTab } from "@/components/clinic/bi/balanco-tab";
import { FiscalNotas } from "@/components/clinic/bi/fiscal-notas";
import { FiscalTab } from "@/components/clinic/bi/fiscal-tab";
import { CadastrosTab } from "@/components/clinic/bi/cadastros-tab";
import { ConciliacaoTab } from "@/components/clinic/bi/conciliacao-tab";

export const metadata = { title: "Financeiro" };
export const dynamic = "force-dynamic";
export const revalidate = 0;
/** Caixa de entrada lê foto/PDF pela IA dentro da server action (B3). */
export const maxDuration = 60;

const TEXTOS: Record<SecaoFin, { titulo: string; subtitulo: string; carregando: string }> = {
  inicio: { titulo: "Financeiro", subtitulo: "O que pede atenção hoje. Só a gestão vê o financeiro.", carregando: "" },
  caixa: { titulo: "Caixa de entrada", subtitulo: "Mande foto, PDF ou XML de boleto e nota; a leitura vira conta a pagar.", carregando: "Abrindo a caixa…" },
  pagar: { titulo: "Contas a pagar", subtitulo: "Rateio, competência, aprovação e pagamento de cada conta.", carregando: "Lendo as contas…" },
  receber: { titulo: "Contas a receber", subtitulo: "Receita que o sistema da clínica não traz: aluguel de sala, venda, repasse.", carregando: "Lendo as contas…" },
  conciliacao: { titulo: "Conciliação", subtitulo: "Extrato do banco × lançamentos, até a diferença dar zero.", carregando: "Lendo o extrato…" },
  fluxo: { titulo: "Fluxo de caixa", subtitulo: "Entradas e saídas do mês, lidas do sistema da clínica.", carregando: "Lendo o sistema da clínica…" },
  dre: { titulo: "DRE", subtitulo: "Resultado do mês pelo plano de contas padrão.", carregando: "Montando a DRE…" },
  cruzamento: { titulo: "Cruzamento", subtitulo: "Faturado no sistema da clínica × nota emitida × dinheiro que entrou.", carregando: "Cruzando faturamento, notas e banco…" },
  convenios: { titulo: "Convênios", subtitulo: "Lote atrasado, glosa e guia que não foi enviada, lidos do sistema da clínica.", carregando: "Lendo os lotes de convênio…" },
  precificacao: { titulo: "Precificação", subtitulo: "Quanto sobra de cada procedimento, por tabela, depois de impostos, repasse, insumos e sala.", carregando: "Calculando os preços…" },
  balanco: { titulo: "Balanço", subtitulo: "O que a empresa tem e o que deve hoje, com o imobilizado depreciado.", carregando: "Montando o balanço…" },
  notas: { titulo: "Notas fiscais", subtitulo: "Notas emitidas, lidas do XML e conferidas nota a nota.", carregando: "Lendo as notas…" },
  fiscal: { titulo: "Ficha fiscal", subtitulo: "Ficha fiscal dos serviços pela reforma tributária.", carregando: "Conferindo as fichas…" },
  cadastros: { titulo: "Cadastros", subtitulo: "Centros de custo, contas bancárias, fornecedores e filiais.", carregando: "Lendo os cadastros…" },
};

/** Nomes antigos das abas (quando o financeiro morava em Relatórios). */
const APELIDOS: Record<string, SecaoFin> = { financeiro: "fluxo" };

/** Módulo Financeiro (01/12/2026): saiu de Relatórios e ganhou menu próprio, no jeito de um sistema financeiro. */
export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<{ aba?: string; mes?: string; meses?: string; abc?: string; conta?: string; arbitrado?: string }> }) {
  const sp = await searchParams;
  if (!(await currentUserCan("financeiro"))) return <ManagerOnly />;
  if (sp.aba && APELIDOS[sp.aba]) {
    const q = new URLSearchParams({ aba: APELIDOS[sp.aba] });
    if (sp.mes) q.set("mes", sp.mes);
    redirect(`${FIN_BASE}?${q}`);
  }
  const secao: SecaoFin = (SECOES_FIN as readonly string[]).includes(sp.aba ?? "") ? (sp.aba as SecaoFin) : "inicio";
  const resumo = secao === "inicio" ? await getResumoFinanceiro().catch(() => null) : null;
  const t = TEXTOS[secao];

  return (
    <FinanceiroShell ativa={secao} titulo={t.titulo} subtitulo={t.subtitulo}>
      {secao === "inicio" ? (
        <div className="space-y-6">
          <FinanceiroInicio resumo={resumo?.ok ? resumo : null} />
          <PastaMes />
        </div>
      ) : (
        <Suspense key={`${secao}-${sp.mes ?? ""}-${sp.meses ?? ""}-${sp.abc ?? ""}-${sp.conta ?? ""}-${sp.arbitrado ?? ""}`} fallback={<p className="text-sm text-slate-500">{t.carregando}</p>}>
          {secao === "caixa" ? (
            <ContasPagarTab modo="caixa" />
          ) : secao === "pagar" ? (
            <ContasPagarTab modo="pagar" />
          ) : secao === "receber" ? (
            <ContasPagarTab modo="pagar" natureza="RECEBER" />
          ) : secao === "conciliacao" ? (
            <ConciliacaoTab contaId={sp.conta} basePath={FIN_BASE} />
          ) : secao === "fluxo" ? (
            <FinanceTab month={sp.mes} />
          ) : secao === "dre" ? (
            <DreTab month={sp.mes} meses={sp.meses} abc={sp.abc} arbitrado={sp.arbitrado === "1"} />
          ) : secao === "cruzamento" ? (
            <CruzamentoTab month={sp.mes} />
          ) : secao === "convenios" ? (
            <ConveniosTab />
          ) : secao === "precificacao" ? (
            <PrecificacaoTab />
          ) : secao === "balanco" ? (
            <BalancoTab />
          ) : secao === "notas" ? (
            <FiscalNotas />
          ) : secao === "fiscal" ? (
            <FiscalTab />
          ) : (
            <CadastrosTab />
          )}
        </Suspense>
      )}
    </FinanceiroShell>
  );
}
