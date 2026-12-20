import { ManagerOnly, currentUserIsManager } from "@/components/clinic/manager-only";
import { PageHeader } from "@/components/clinic/page-header";
import { FormSettings } from "@/components/clinic/form-settings";
import { getFormSettings } from "@/actions/patient-forms";

export const metadata = { title: "Ficha prévia" };
export const dynamic = "force-dynamic";

export default async function FichaPage() {
  if (!(await currentUserIsManager())) return <ManagerOnly />;
  const settings = await getFormSettings();
  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="Ficha prévia"
          subtitle="O paciente recebe o link junto com o lembrete da véspera, responde pelo celular e avisa a chegada pelo mesmo link."
        />
        <FormSettings initial={settings} />
      </div>
    </div>
  );
}
