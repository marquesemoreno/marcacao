import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { PanelThemeDefault } from "@/components/panel-theme-default";
import { authOptions } from "@/lib/auth";
import { UserMenu } from "@/components/clinic/user-menu";
import { GlobalSearch } from "@/components/clinic/global-search";
import { Logo } from "@/components/brand/logo";
import { ClinicNav } from "@/components/clinic/clinic-nav";
import { ClinicSidebar } from "@/components/clinic/clinic-sidebar";
import { CopilotLauncher } from "@/components/clinic/copilot/copilot-launcher";
import { getClinicInfo } from "@/actions/clinic";
import { getClinicRole, isLive, twoFactorGate } from "@/lib/session";
import { redirect } from "next/navigation";
import { cache } from "react";

/** Uma consulta da clínica por requisição (título da página + layout usavam duas). */
const loadClinicInfo = cache(() => getClinicInfo());

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Título por página no painel: "Chat · Urolaser · Conecta Saúde" (cada página define
 * só o próprio nome em `metadata.title`). Antes todas herdavam o título do site dos
 * pacientes ("Consultas e Exames Perto de Você"). */
export async function generateMetadata(): Promise<Metadata> {
  const clinic = await loadClinicInfo().catch(() => null);
  if (!clinic) return { title: "Conecta Saúde" };
  return { title: { template: `%s · ${clinic.tradeName} · Conecta Saúde`, default: `${clinic.tradeName} · Conecta Saúde` } };
}

export default async function ClinicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getServerSession(authOptions);
  if (session && !(await isLive(session))) redirect("/sair");
  const twoFactorSetup = await twoFactorGate(session);
  if (twoFactorSetup) redirect(twoFactorSetup);
  const clinic = await loadClinicInfo();
  const isExclusive = Boolean(clinic.whatsappInstance);
  const role = session?.user.id ? await getClinicRole(session.user.id) : "RECEPCAO";

  return (
    // relative: segura aqui dentro os sr-only (absolutos); sem ele esticavam a página e criavam 2ª rolagem.
    <div className="panel-canvas relative flex h-screen w-screen overflow-hidden text-slate-900 dark:text-slate-100">
      <PanelThemeDefault />
      <ClinicSidebar tradeName={clinic.tradeName} userName={session?.user.name} isExclusive={isExclusive} role={role} />

      {/* Barra superior compacta — só no mobile, onde o trilho fica escondido. */}
      <header className="md:hidden flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 fixed top-0 inset-x-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <Logo variant="icon-only" size="sm" />
          <span className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">{clinic.tradeName}</span>
        </div>
        <UserMenu userName={session?.user.name} subtitle={`Equipe · ${clinic.tradeName}`} side="bottom" compact />
      </header>

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden md:pt-0 pt-14">
        <div className="forest-rail md:hidden">
          <ClinicNav exclusiveWhatsapp={isExclusive} orientation="horizontal" role={role} />
        </div>
        {/* Conteúdo Principal em Tela Cheia */}
        <main className="flex-1 overflow-hidden flex flex-col">{children}</main>
      </div>

      <CopilotLauncher />
      <GlobalSearch />
    </div>
  );
}
