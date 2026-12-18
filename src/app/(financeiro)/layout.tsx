import type { Metadata } from "next";
import { Suspense, cache } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { ArrowLeft } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { isLive, twoFactorGate } from "@/lib/session";
import { getClinicInfo } from "@/actions/clinic";
import { getResumoFinanceiro } from "@/actions/fin-resumo";
import { currentUserCan } from "@/components/clinic/manager-only";
import { PanelThemeDefault } from "@/components/panel-theme-default";
import { Logo } from "@/components/brand/logo";
import { UserMenu } from "@/components/clinic/user-menu";
import { FinanceiroSidebar } from "@/components/clinic/financeiro/financeiro-sidebar";
import { FinanceiroNav } from "@/components/clinic/financeiro/financeiro-nav";
import { GlobalSearch } from "@/components/clinic/global-search";

const loadClinicInfo = cache(() => getClinicInfo());

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata(): Promise<Metadata> {
  const clinic = await loadClinicInfo().catch(() => null);
  if (!clinic) return { title: "Financeiro · Conecta Saúde" };
  return { title: { template: `%s · ${clinic.tradeName} · Conecta Saúde`, default: `Financeiro · ${clinic.tradeName} · Conecta Saúde` } };
}

/** Módulo Financeiro (01/12/2026): sistema à parte, com o próprio trilho lateral — o menu da
 * clínica sai e entram as seções do financeiro, como num sistema financeiro. Mesma sessão e
 * mesmo endereço (/clinic/financeiro); só a gestão entra. */
export default async function FinanceiroLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/entrar");
  if (!(await isLive(session))) redirect("/sair");
  const twoFactorSetup = await twoFactorGate(session);
  if (twoFactorSetup) redirect(twoFactorSetup);
  if (!(await currentUserCan("financeiro"))) redirect("/clinic");
  const clinic = await loadClinicInfo();
  const resumo = await getResumoFinanceiro().catch(() => null);
  const contadores = resumo?.ok ? { caixa: resumo.caixa.paraLancar + resumo.caixa.aguardandoInfo, aprovar: resumo.aprovacao.quantidade } : undefined;

  return (
    // relative: segura aqui dentro os sr-only (absolutos); sem ele esticavam a página e criavam 2ª rolagem.
    <div className="panel-canvas relative flex h-screen w-screen overflow-hidden text-slate-900 dark:text-slate-100">
      <PanelThemeDefault />
      <FinanceiroSidebar tradeName={clinic.tradeName} userName={session.user.name} contadores={contadores} />

      {/* Celular: barra de cima com a volta ao painel e as seções numa faixa. */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 dark:border-slate-800 dark:bg-slate-900/95 md:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/clinic" prefetch={false} aria-label="Voltar ao painel da clínica" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300">
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Link>
          <Logo variant="icon-only" size="sm" />
          <span className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">Financeiro · {clinic.tradeName}</span>
        </div>
        <UserMenu userName={session.user.name} subtitle={`Equipe · ${clinic.tradeName}`} side="bottom" compact />
      </header>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden pt-14 md:pt-0">
        <div className="forest-rail md:hidden">
          <Suspense>
            <FinanceiroNav contadores={contadores} orientation="horizontal" />
          </Suspense>
        </div>
        <main className="flex flex-1 flex-col overflow-hidden">{children}</main>
      </div>
      {/* O cabeçalho das páginas tem o "Buscar /" do painel. */}
      <GlobalSearch />
    </div>
  );
}
