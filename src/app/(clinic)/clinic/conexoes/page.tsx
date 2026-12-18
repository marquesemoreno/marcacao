import { PageHeader } from "@/components/clinic/page-header";
import { ManagerOnly, currentUserIsManager } from "@/components/clinic/manager-only";
import { ConnectionsList } from "@/components/clinic/connections-list";
import { getConnections } from "@/actions/connections";

export const metadata = { title: "Conexões" };
export const dynamic = "force-dynamic";

/** Configurações › Conexões: a situação de cada serviço ligado à clínica, numa tela só. */
export default async function ClinicConnectionsPage() {
  if (!(await currentUserIsManager())) return <ManagerOnly />;
  const cards = await getConnections();
  return (
    <div className="soft-canvas h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader title="Conexões" subtitle="Se cada serviço ligado à clínica está funcionando" />
        <ConnectionsList cards={cards} />
      </div>
    </div>
  );
}
