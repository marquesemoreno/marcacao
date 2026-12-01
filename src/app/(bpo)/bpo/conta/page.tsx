import { ChangePasswordForm } from "@/components/account/change-password-form";
import { SecurityPanel } from "@/components/account/security-panel";

export const metadata = { title: "Minha conta · BPO financeiro" };

/** BPO: troca de senha, verificação em duas etapas (obrigatória para quem atende a carteira)
 * e últimas entradas. Mesmos componentes da Minha conta do admin. */
export default async function BpoContaPage({ searchParams }: { searchParams: Promise<{ "2fa"?: string }> }) {
  const twoFactorRequired = (await searchParams)["2fa"] === "obrigatorio";
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold tracking-tight">Minha conta</h1>
      {twoFactorRequired && (
        <p
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Quem atende a carteira do BPO enxerga o financeiro de vários clientes, por isso a verificação em duas etapas é obrigatória.
          Ative abaixo, em “Verificação em duas etapas”, com um app autenticador no celular. Depois disso a carteira libera.
        </p>
      )}
      <div className="flex flex-wrap items-start gap-6">
        <ChangePasswordForm />
        <SecurityPanel />
      </div>
    </div>
  );
}
