import { ChangePasswordForm } from "@/components/account/change-password-form";
import { PageHeader } from "@/components/clinic/page-header";
import { SecurityPanel } from "@/components/account/security-panel";

export const metadata = { title: "Minha conta" };

/** Admin: troca de senha, verificação em duas etapas e últimas entradas. */
export default async function AdminContaPage({ searchParams }: { searchParams: Promise<{ "2fa"?: string }> }) {
  const twoFactorRequired = (await searchParams)["2fa"] === "obrigatorio";
  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader title="Minha conta" search={false} />
        {twoFactorRequired && (
          <p role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            Sua função exige a verificação em duas etapas. Ative abaixo, em “Verificação em duas etapas”, para voltar a usar o painel.
          </p>
        )}
        <div className="flex flex-wrap items-start gap-6">
          <ChangePasswordForm />
          <SecurityPanel />
        </div>
      </div>
    </div>
  );
}
