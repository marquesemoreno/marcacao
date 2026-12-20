import { ManagerOnly, currentUserIsManager } from "@/components/clinic/manager-only";
import { PageHeader } from "@/components/clinic/page-header";
import { ReturnIntervalSettings } from "@/components/clinic/return-interval-settings";
import { getReturnIntervalSettings } from "@/actions/return-intervals";

export const metadata = { title: "Retorno" };
export const dynamic = "force-dynamic";

export default async function RetornoPage() {
  if (!(await currentUserIsManager())) return <ManagerOnly />;
  const settings = await getReturnIntervalSettings();
  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="Retorno"
          subtitle="Em quantos dias cada paciente deve voltar. Vale para o passo Retorno da régua e para o “Retorno sugerido” na Agenda."
        />
        <ReturnIntervalSettings initial={settings} />
      </div>
    </div>
  );
}
