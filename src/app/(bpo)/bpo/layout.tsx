import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isLive, twoFactorGate } from "@/lib/session";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";

/** Área do escritório de BPO financeiro: carteira de clientes e o financeiro de cada um. */
export default async function BpoLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/entrar");
  if (!(await isLive(session))) redirect("/sair");
  if (session.user.role !== "BPO" && session.user.role !== "ADMIN") redirect("/entrar");
  const twoFactorSetup = await twoFactorGate(session);
  if (twoFactorSetup) redirect(twoFactorSetup);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="print:hidden sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">
          <div className="flex items-center gap-4">
            <Logo variant="full" size="sm" adaptive />
            <nav aria-label="BPO" className="flex gap-3 text-sm font-medium">
              <Link href="/bpo" className="text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white">
                Carteira
              </Link>
              {session.user.role === "ADMIN" && (
                <Link href="/admin/bpo" className="text-slate-500 hover:text-slate-950 dark:hover:text-white">
                  Escritórios
                </Link>
              )}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={session.user.role === "ADMIN" ? "/admin/conta" : "/bpo/conta"}
              className="max-w-[10rem] truncate text-sm text-slate-500 hover:text-slate-950 hover:underline dark:hover:text-white"
              title="Minha conta: senha e verificação em duas etapas"
            >
              {session.user.name}
            </Link>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 print:p-0">{children}</main>
    </div>
  );
}
