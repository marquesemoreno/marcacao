import { PageHeader } from "@/components/clinic/page-header";
import { MarketingAssistant } from "@/components/clinic/marketing-assistant";
import { requireClinicPermission } from "@/lib/session";

export const metadata = { title: "Assistente de Marketing" };
export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  const allowed = await requireClinicPermission("relatorios").then(() => true, () => false);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assistente de Marketing"
        subtitle="Campanhas de Google Ads e Meta Ads com os dados da clínica, dentro das regras de publicidade médica"
      />
      {allowed ? (
        <MarketingAssistant />
      ) : (
        <p className="rounded-2xl bg-white p-6 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-400">
          Esta tela é da gestão e do marketing da clínica.
        </p>
      )}
    </div>
  );
}
